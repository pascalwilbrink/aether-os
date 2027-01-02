import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Not, type Repository } from 'typeorm';

import { DomainError, Transactional, type ApiTypes } from '@hephaestus/core';
import type { BudgetScope } from '@hephaestus/models';
import {
  TaskPlanUnusableError,
  ArtifactRejectedError,
  ArtifactsService,
  type ArtifactSource,
  type CompletionReview,
  type NewArtifact,
  type NewPullRequest,
} from '@hephaestus/artifacts';
import {
  InvalidTaskTransitionError,
  MAX_PLAN_REVISIONS,
  TaskQueue,
  TasksService,
  type TaskFailureReason,
  type TaskResponse,
  type TaskStatus,
} from '@hephaestus/tasks';

import {
  ACTIVE_EXECUTION,
  ExecutionEntity,
  type ExecutionStatus,
} from './execution.entity.js';
import { ExecutionMapper } from './execution.mapper.js';
import type { PlanFailure, PlanSubtask } from './agent-runtime.js';
import type { ExecutionFailureReason } from './runner.errors.js';
import type { ExecutionActivity } from './execution-activity.js';
import { ExecutionEventsService } from './execution-events.service.js';
import { RUNNER_OPTIONS, type RunnerOptions } from './runner.options.js';

/** An active execution the reaper found past one of its timeouts. */
export interface StaleExecution {
  id: string;
  organizationId: string;
  taskId: string;
  sandboxReference: Record<string, unknown> | null;
  /** Which timeout: the run's (fails with `timeout`) or a lost runner. */
  expired: 'run' | 'provisioning' | 'heartbeat';
}

/** A task's statuses while it waits a long time, its sandbox gone (docs/tasks.md). */
const WAITING_STATUSES: ReadonlySet<string> = new Set([
  'awaiting_review',
  'waiting',
  'paused',
]);

const TASK_FAILURE: Record<
  Exclude<ExecutionFailureReason, 'interrupted'>,
  TaskFailureReason
> = {
  agent_failed: 'agent_failed',
  timeout: 'timeout',
  infrastructure: 'infrastructure',
  access_denied: 'access_denied',
  verification_failed: 'verification_failed',
  policy_denied: 'policy_denied',
  scaffold_failed: 'scaffold_failed',
};

/**
 * Executions (docs/tasks.md, Executions) and what their ends mean for the
 * task: every change to an execution and the task's transition happen in
 * one transaction, with the execution row locked first. Anything that finds
 * its execution already ended (the reaper got there first, or the task was
 * cancelled) changes nothing.
 */
@Injectable()
export class ExecutionsService {
  private readonly logger = new Logger(ExecutionsService.name);

  /** How many times a task's agent ran (docs/outcomes.md). */
  /**
   * The reviewing agent's reviews of a task's executions, `not_reviewed`
   * left out, and their blocking findings (the outcomes' backfill).
   */
  async agentReviewTotals(
    taskId: string,
  ): Promise<{ rounds: number; blocking: number }> {
    const executions = await this.executions.find({
      where: { taskId },
      select: { id: true, agentReviews: true },
    });
    let rounds = 0;
    let blocking = 0;
    for (const review of executions.flatMap((e) => e.agentReviews)) {
      if (review.outcome === 'not_reviewed') continue;
      rounds += 1;
      blocking += review.findings.filter(
        (f) => f.severity === 'blocking',
      ).length;
    }
    return { rounds, blocking };
  }

  countForTask(taskId: string): Promise<number> {
    return this.executions.countBy({ taskId });
  }

  constructor(
    @InjectRepository(ExecutionEntity)
    private readonly executions: Repository<ExecutionEntity>,
    private readonly mapper: ExecutionMapper,
    private readonly tasks: TasksService,
    private readonly queue: TaskQueue,
    private readonly artifacts: ArtifactsService,
    @Inject(RUNNER_OPTIONS) private readonly options: RunnerOptions,
    private readonly events: ExecutionEventsService,
  ) {}

  /** The execution's activity log (docs/tasks.md, Activity). */
  activityFor(executionId: string): ExecutionActivity {
    return this.events.activityFor(executionId);
  }

  /**
   * Claims the next task (`TaskQueue`: `provisioning`) and records its new
   * execution, in one transaction; null if nothing can start now.
   */
  @Transactional()
  async claim(
    runnerId: string,
  ): Promise<{ task: TaskResponse; executionId: string } | null> {
    const task = await this.queue.claimNext(this.options.limits);
    if (!task) {
      return null;
    }
    return { task, executionId: await this.start(task, runnerId) };
  }

  private async start(task: TaskResponse, runnerId: string): Promise<string> {
    const previous = await this.executions.count({
      where: { taskId: task.id },
    });
    const entity = this.mapper.toEntity(
      task,
      previous + 1,
      runnerId,
      new Date(),
    );
    await this.executions.save(entity);
    return entity.id;
  }

  /**
   * The sandbox is ready: the execution runs, the task is `running`, and the
   * run timeout starts; returns the deadline. Null if the execution ended
   * meanwhile, or the task was cancelled (the execution is then too).
   */
  @Transactional()
  async markRunning(
    executionId: string,
    sandboxReference: Record<string, unknown> | null,
  ): Promise<Date | null> {
    const execution = await this.lock(executionId);
    if (execution?.status !== 'provisioning') {
      return null;
    }
    const now = new Date();
    execution.status = 'running';
    execution.sandboxReference = sandboxReference;
    execution.heartbeatAt = now;
    execution.deadlineAt = new Date(now.getTime() + this.options.runTimeoutMs);
    await this.executions.save(execution);
    if (!(await this.moveTask(execution, [['run', 'sandbox-ready']]))) {
      await this.end(execution, 'cancelled', {});
      return null;
    }
    return execution.deadlineAt;
  }

  /**
   * The runner is alive and still running it. Returns whether the execution
   * is still active, and the task's status (a cancelled task must stop).
   */
  async heartbeat(
    executionId: string,
  ): Promise<{ active: boolean; taskStatus: TaskStatus | null }> {
    const result = await this.executions.update(
      { id: executionId, status: In([...ACTIVE_EXECUTION]) },
      { heartbeatAt: new Date() },
    );
    const execution = await this.executions.findOne({
      where: { id: executionId },
      select: { id: true, organizationId: true, taskId: true },
    });
    return {
      active: (result.affected ?? 0) > 0,
      taskStatus: execution
        ? await this.tasks.statusOf(execution.organizationId, execution.taskId)
        : null,
    };
  }

  /**
   * The agent finished and its checks passed: its artifacts become final
   * (or drafts, for review), and the task goes through `delivering` to
   * `succeeded`, or stays `delivering` while a pull request is to be
   * opened (`Deliveries`).
   */
  @Transactional()
  async complete(
    source: ArtifactSource,
    summary: string,
    review: CompletionReview,
  ): Promise<void> {
    const execution = await this.lock(source.executionId);
    if (execution?.status !== 'running') {
      return;
    }
    const outcome = await this.artifacts.complete(source, summary, review);
    if (!outcome) {
      // Finished without anything to show for it.
      await this.end(execution, 'failed', {
        failureReason: 'agent_failed',
        error:
          'The agent finished without an outcome (no answer, no artifacts)',
      });
      await this.moveTask(execution, [['fail', 'agent_failed']], {
        failureReason: 'agent_failed',
      });
      return;
    }
    await this.end(execution, 'completed', { summary });
    // The task is `verifying`: its checks passed (`startVerifying`).
    if (
      (await this.tasks.get(source.taskId)).planFailure &&
      !(await this.artifacts.isPlan(outcome.primaryArtifactId))
    ) {
      // Asked to revise its plan after a subtask failed, the agent gave up
      // (docs/tasks.md, Subtask failure).
      await this.moveTask(execution, [['fail', 'plan-abandoned']], {
        failureReason: 'subtask_failed',
      });
      return;
    }
    if (outcome.draftArtifactIds.length > 0) {
      // Drafts wait for people; the sandbox goes (docs/tasks.md).
      await this.moveTask(execution, [['await-review', 'drafts']], {
        draftArtifactIds: outcome.draftArtifactIds,
      });
      return;
    }
    if (await this.plannedSubtasks(execution)) {
      // A plan: its subtasks do the work, and the task waits for them.
      return;
    }
    if (
      (await this.artifacts.undeliveredPullRequests(source.taskId)).length > 0
    ) {
      // A pull request to open: the runner delivers it, then succeeds.
      await this.moveTask(execution, [['deliver', 'verified']], {});
      return;
    }
    await this.moveTask(
      execution,
      [
        ['deliver', 'verified'],
        ['succeed', 'nothing-to-deliver'],
      ],
      {
        outcome: {
          primaryArtifactId: outcome.primaryArtifactId,
          artifactIds: await this.artifacts.finalIds(source.taskId),
          approvedBy: null,
        },
      },
    );
  }

  /**
   * The agent finished a run: settles its outcome (`ArtifactsService.settle`)
   * and moves the task to `verifying`. False when it produced nothing at all
   * (the execution then fails `agent_failed`).
   */
  @Transactional()
  async startVerifying(
    source: ArtifactSource,
    summary: string,
  ): Promise<boolean> {
    const execution = await this.lock(source.executionId);
    if (execution?.status !== 'running') {
      return false;
    }
    if (!(await this.artifacts.settle(source, summary))) {
      return false;
    }
    return this.moveTask(execution, [['verify', 'agent-finished']]);
  }

  /** What the checks look at (the run's artifacts, and the task's final ones). */
  artifactsToVerify(taskId: string, executionId: string) {
    return this.artifacts.forVerification(taskId, executionId);
  }

  /**
   * Records a round of checks: a verification artifact, and `task.verified`
   * (for Kriterion). If any failed and the agent gets another try, the task
   * goes back to `running`.
   */
  /**
   * Back to the agent in the same execution, after its checks passed
   * (docs/git.md: a branch conflict to resolve; docs/agent-reviews.md: the
   * reviewing agent's findings). Nothing changes once the
   * execution ended.
   */
  @Transactional()
  async returnToAgent(
    source: ArtifactSource,
    reason: 'branch-conflict' | 'agent-review',
  ): Promise<void> {
    const execution = await this.lock(source.executionId);
    if (execution?.status !== 'running') {
      return;
    }
    await this.moveTask(execution, [['run', reason]]);
  }

  @Transactional()
  async recordVerification(
    source: ArtifactSource,
    round: number,
    results: ApiTypes.CriterionResult[],
    retry: boolean,
  ): Promise<void> {
    const execution = await this.lock(source.executionId);
    if (execution?.status !== 'running') {
      return;
    }
    await this.artifacts.recordVerification(source, round, results);
    await this.tasks.recordVerification(source.organizationId, source.taskId, {
      executionId: source.executionId,
      agentVersionId: source.agentVersionId,
      round,
      passed: results.every((result) => result.outcome !== 'failed'),
      results: results.map(({ key, outcome }) => ({ key, outcome })),
    });
    if (retry) {
      await this.moveTask(execution, [['run', 'checks-failed']]);
    }
  }

  /**
   * Keeps what the reviewing agent said with the execution, and publishes
   * `task.agent-reviewed`; when its findings go back, the task is `running`
   * again (docs/agent-reviews.md).
   */
  @Transactional()
  async recordAgentReview(
    source: ArtifactSource,
    review: Omit<ApiTypes.AgentReview, 'round' | 'reviewedAt'>,
  ): Promise<void> {
    const execution = await this.lock(source.executionId);
    if (execution?.status !== 'running') {
      return;
    }
    const round = execution.agentReviews.length + 1;
    execution.agentReviews = [
      ...execution.agentReviews,
      { ...review, round, reviewedAt: new Date().toISOString() },
    ];
    await this.executions.save(execution);
    const count = (severity: ApiTypes.AgentReviewFinding['severity']) =>
      review.findings.filter((f) => f.severity === severity).length;
    await this.tasks.recordAgentReview(source.organizationId, source.taskId, {
      executionId: source.executionId,
      agentVersionId: source.agentVersionId,
      reviewerAgentId: review.agentId,
      reviewerAgentVersionId: review.agentVersionId,
      round,
      outcome: review.outcome,
      sentBack: review.sentBack,
      blocking: count('blocking'),
      notes: count('note'),
    });
    if (review.sentBack) {
      await this.returnToAgent(source, 'agent-review');
    }
  }

  /** A task's agent reviews so far, over its executions, oldest first. */
  async agentReviewsOf(taskId: string): Promise<ApiTypes.AgentReview[]> {
    const executions = await this.executions.find({
      where: { taskId },
      order: { number: 'ASC' },
      select: { id: true, number: true, agentReviews: true },
    });
    return executions.flatMap((execution) => execution.agentReviews);
  }

  /** What reviewers sent back for the task's next run (a revision). */
  revisionRequests(taskId: string) {
    return this.artifacts.revisionRequests(taskId);
  }

  /**
   * For a planning task whose subtask failed (docs/tasks.md, Subtask
   * failure): what its agent is told before it revises the plan. Null for
   * any other run.
   */
  async planFailureFor(task: TaskResponse): Promise<PlanFailure | null> {
    const failure = task.planFailure;
    if (!failure) {
      return null;
    }
    // Every task of the plan, groups' parts after their group.
    const subtasks: PlanSubtask[] = [];
    const visit = async (parentId: string, groupKey: string | null) => {
      for (const subtask of await this.tasks.planSubtasks(
        task.organizationId,
        parentId,
        failure.planArtifactId,
      )) {
        const entryKey =
          subtask.origin?.kind === 'task-plan' ? subtask.origin.entryKey : '';
        subtasks.push({
          taskId: subtask.id,
          entryKey,
          groupKey,
          title: subtask.title,
          status: subtask.status,
          failureReason: subtask.failureReason,
        });
        await visit(subtask.id, entryKey);
      }
    };
    await visit(task.id, null);
    // A group fails because one of its parts did: that part is the one to
    // describe (the deepest that failed under the failed subtask).
    let failed = subtasks.find(
      (subtask) => subtask.taskId === failure.failedTaskId,
    );
    while (failed) {
      const key = failed.entryKey;
      const part =
        subtasks.find(
          (subtask) =>
            subtask.groupKey === key &&
            subtask.status === 'failed' &&
            subtask.failureReason !== 'subtask_failed',
        ) ??
        subtasks.find(
          (subtask) => subtask.groupKey === key && subtask.status === 'failed',
        );
      if (!part) break;
      failed = part;
    }
    if (!failed) {
      return null;
    }
    const last = await this.executions.findOne({
      where: { taskId: failed.taskId },
      order: { number: 'DESC' },
    });
    return {
      revision: failure.revision,
      maxRevisions: MAX_PLAN_REVISIONS,
      failed: {
        ...failed,
        error: last?.error ?? null,
        summary: last?.summary ?? null,
        partialArtifacts: await this.artifacts.partialsOf(failed.taskId),
      },
      subtasks,
    };
  }

  /**
   * Records an artifact the agent produced, while its execution runs
   * (`ArtifactRejectedError` once it ended: nothing is recorded for an
   * execution that's over).
   */
  @Transactional()
  async recordArtifact(
    source: ArtifactSource,
    input: NewArtifact,
  ): Promise<string> {
    const execution = await this.executions.findOne({
      where: { id: source.executionId },
      lock: { mode: 'pessimistic_read' },
    });
    if (execution?.status !== 'running') {
      throw new ArtifactRejectedError('The execution has ended');
    }
    return (await this.artifacts.record(source, input)).id;
  }

  /**
   * Records the pushed commits as a `pull_request` artifact (Hephaestus's
   * own), or a replay's as its `Changes`.
   */
  async recordPullRequest(
    source: ArtifactSource,
    input: NewPullRequest | NewArtifact,
  ): Promise<string> {
    return (await this.artifacts.record(source, input)).id;
  }

  /**
   * The execution failed. A retryable infrastructure failure requeues the
   * task with backoff while the attempt has failures left (docs/tasks.md,
   * Retries); `interrupted` always requeues and doesn't count; anything else
   * fails the task with the matching reason.
   */
  @Transactional()
  async fail(
    executionId: string,
    reason: ExecutionFailureReason,
    error: string,
    retryable = reason === 'infrastructure',
  ): Promise<void> {
    const execution = await this.lock(executionId);
    if (!execution || !ACTIVE_EXECUTION.includes(execution.status)) {
      return;
    }
    await this.end(execution, 'failed', { failureReason: reason, error });
    await this.artifacts.abandon(execution.id);

    if (reason === 'interrupted') {
      await this.moveTask(execution, [['requeue', 'interrupted']]);
      return;
    }
    if (reason === 'infrastructure' && retryable) {
      const failures = await this.executions.count({
        where: {
          taskId: execution.taskId,
          attempt: execution.attempt,
          failureReason: 'infrastructure',
        },
      });
      if (failures < this.options.maxInfrastructureFailures) {
        const delay = this.options.retryBackoffMs * 2 ** (failures - 1);
        await this.moveTask(execution, [['requeue', 'infrastructure-retry']], {
          notBefore: new Date(Date.now() + delay),
        });
        return;
      }
    }
    await this.moveTask(execution, [['fail', reason]], {
      failureReason: TASK_FAILURE[reason],
    });
  }

  /** The task was cancelled; the execution stopped (or was abandoned). */
  /**
   * A budget ran out (docs/models.md, Budgets): the execution ends `paused`
   * and the task pauses with the budget named, until it has room again
   * (`PausedTasks`). The execution's unfinished work isn't carried over:
   * its pending artifacts become `partial`, as for any execution that ends
   * without an outcome, and the next execution starts afresh.
   */
  @Transactional()
  async pause(
    executionId: string,
    scope: BudgetScope,
    error: string,
  ): Promise<void> {
    const execution = await this.lock(executionId);
    if (!execution || !ACTIVE_EXECUTION.includes(execution.status)) {
      return;
    }
    await this.end(execution, 'paused', { error });
    await this.artifacts.abandon(execution.id);
    await this.moveTask(execution, [['pause', `budget-exceeded:${scope}`]], {
      pausedFor: scope,
    });
  }

  @Transactional()
  async cancelled(executionId: string): Promise<void> {
    const execution = await this.lock(executionId);
    if (execution && ACTIVE_EXECUTION.includes(execution.status)) {
      await this.end(execution, 'cancelled', {});
      await this.artifacts.abandon(execution.id);
    }
  }

  /** Active executions past a timeout, for the reaper. */
  async stale(now = new Date()): Promise<StaleExecution[]> {
    const ago = (ms: number) => new Date(now.getTime() - ms);
    const found = await this.executions.find({
      where: [
        {
          status: In([...ACTIVE_EXECUTION]),
          heartbeatAt: LessThan(ago(this.options.heartbeatTimeoutMs)),
        },
        {
          status: 'provisioning',
          startedAt: LessThan(ago(this.options.provisioningTimeoutMs)),
        },
        // The runner aborts at the deadline; this catches one that didn't.
        {
          status: 'running',
          deadlineAt: LessThan(ago(this.options.stopGraceMs)),
        },
      ],
      take: 100,
    });
    return found.map((execution) => ({
      id: execution.id,
      organizationId: execution.organizationId,
      taskId: execution.taskId,
      sandboxReference: execution.sandboxReference,
      expired:
        execution.heartbeatAt < ago(this.options.heartbeatTimeoutMs)
          ? 'heartbeat'
          : execution.status === 'provisioning'
            ? 'provisioning'
            : 'run',
    }));
  }

  /** The repository the execution works in, or what the agent committed there. */
  async recordRepository(
    executionId: string,
    repository: ApiTypes.ExecutionRepository,
  ): Promise<void> {
    await this.executions.update({ id: executionId }, { repository });
    const execution = await this.executions.findOne({
      where: { id: executionId },
      select: { id: true, taskId: true },
    });
    if (execution) {
      await this.tasks.recordStartCommit(execution.taskId, repository.baseSha);
    }
  }

  /** What the task's scaffold wrote (docs/archeion.md, Scaffolds on tasks). */
  async recordScaffold(
    executionId: string,
    scaffold: ApiTypes.ExecutionScaffold,
  ): Promise<void> {
    await this.executions.update({ id: executionId }, { scaffold });
  }

  /**
   * The workspace the task's latest execution kept, if that execution kept
   * one (docs/tasks.md, Sandboxes across long waits): an older one isn't
   * restored, since the latest ran after it and kept nothing.
   */
  async keptWorkspace(taskId: string): Promise<{
    executionId: string;
    kept: NonNullable<ApiTypes.ExecutionWorkspace['kept']>;
  } | null> {
    const [latest] = await this.executions.find({
      where: { taskId, endedAt: Not(IsNull()) },
      order: { endedAt: 'DESC', number: 'DESC' },
      select: { id: true, workspace: true },
      take: 1,
    });
    const kept = latest?.workspace?.kept;
    return kept ? { executionId: latest.id, kept } : null;
  }

  /** Whether the execution left its task waiting: for a review, its subtasks or a budget. */
  async leftWaiting(organizationId: string, taskId: string): Promise<boolean> {
    const status = await this.tasks.statusOf(organizationId, taskId);
    return status !== null && WAITING_STATUSES.has(status);
  }

  /** Where the execution's workspace came from, and what it kept. */
  async recordWorkspace(
    executionId: string,
    change: Partial<ApiTypes.ExecutionWorkspace>,
  ): Promise<void> {
    await this.executions
      .createQueryBuilder()
      .update()
      .set({
        workspace: () =>
          `COALESCE(workspace, '{"restoredFrom":null,"kept":null,"notKept":null}'::jsonb) || :change::jsonb`,
      })
      .setParameter('change', JSON.stringify(change))
      .where('id = :id', { id: executionId })
      .execute();
  }

  /** The trace the execution runs in (once its span started). */
  async recordTrace(executionId: string, traceId: string): Promise<void> {
    await this.executions.update({ id: executionId }, { traceId });
  }

  /** The sandbox is gone; forget its reference. */
  async sandboxDestroyed(executionId: string): Promise<void> {
    await this.executions.update(
      { id: executionId },
      { sandboxReference: null },
    );
  }

  private lock(executionId: string): Promise<ExecutionEntity | null> {
    return this.executions.findOne({
      where: { id: executionId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async end(
    execution: ExecutionEntity,
    status: ExecutionStatus,
    fields: Partial<
      Pick<ExecutionEntity, 'summary' | 'failureReason' | 'error'>
    >,
  ): Promise<void> {
    Object.assign(execution, fields, { status, endedAt: new Date() });
    await this.executions.save(execution);
  }

  /**
   * Moves the task on; false if it can't (it was cancelled meanwhile): the
   * execution stands as it is and so does the task.
   */
  /**
   * Makes the execution's plan, if its outcome is one, into subtasks (the
   * task then `waiting`). A plan that can't be made any more (its agent
   * archived since it was checked) fails the task `agent_failed`.
   */
  private async plannedSubtasks(execution: ExecutionEntity): Promise<boolean> {
    try {
      return await this.artifacts.materializePlan(
        execution.organizationId,
        execution.taskId,
        execution.id,
      );
    } catch (error) {
      if (!(
        error instanceof DomainError || error instanceof TaskPlanUnusableError
      )) {
        throw error;
      }
      this.logger.log(
        `Task ${execution.taskId}'s plan couldn't become subtasks: ${error.message}`,
      );
      await this.moveTask(execution, [['fail', 'plan-invalid']], {
        failureReason: 'agent_failed',
      });
      return true;
    }
  }

  private async moveTask(
    execution: ExecutionEntity,
    steps: [Parameters<TasksService['transition']>[2], string][],
    options: {
      notBefore?: Date;
      failureReason?: TaskFailureReason;
      outcome?: {
        primaryArtifactId: string;
        artifactIds: string[];
        approvedBy: string | null;
      };
      draftArtifactIds?: string[];
      pausedFor?: BudgetScope;
    } = {},
  ): Promise<boolean> {
    try {
      for (const [action, reason] of steps) {
        await this.tasks.transition(
          execution.organizationId,
          execution.taskId,
          action,
          options.failureReason ?? null,
          {
            notBefore: options.notBefore,
            reason,
            outcome: options.outcome,
            draftArtifactIds: options.draftArtifactIds,
            pausedFor: options.pausedFor,
          },
        );
      }
      return true;
    } catch (error) {
      if (!(error instanceof InvalidTaskTransitionError)) {
        throw error;
      }
      this.logger.log(
        `Task ${execution.taskId} moved on without execution ${execution.id}: ${error.message}`,
      );
      return false;
    }
  }
}
