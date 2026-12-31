import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  assertIfMatch,
  DomainEvents,
  findPage,
  KairosEvents,
  mapPage,
  OnDomainEvent,
  Transactional,
  type ApiTypes,
  type DomainEvent,
  type ErgonEvents,
  type HephaestusEvents,
  type Page,
  type PageRequest,
  type PolisEvents,
} from '@kairos/core';

import type { CatalogueEntry } from '../events/catalogue.js';
import { concurrencyLimit, untrustedInputsOf } from '../triggers.js';
import {
  durationMs,
  fillCondition,
  holds,
  MAX_STEP_RUNS,
  renderText,
  scopeOf,
  type Scope,
  type StepResult,
  type WorkflowDefinition,
  type WorkflowStep,
} from './definitions.js';
import {
  WorkflowRunEntity,
  type WorkflowRunFailure,
  type WorkflowRunWorkContext,
} from './workflow-run.entity.js';
import {
  laneOf,
  MAIN_PATH,
  WorkflowStepRunEntity,
  type BranchState,
  type StepLane,
} from './workflow-step-run.entity.js';
import { WorkflowTaskCancellations } from './workflow-task-cancellations.js';
import {
  WorkflowArchivedError,
  WorkflowNotPublishedError,
  WorkflowRunEndedError,
  WorkflowStepNotWaitingError,
} from './workflow.errors.js';
import { WorkflowMapper, type NewRun } from './workflow.mapper.js';
import { WorkflowsService } from './workflows.service.js';

type TaskCreate = HephaestusEvents.TaskCreate;
type Detail = ApiTypes.WorkflowRunDetail;
type TaskStep = Extract<WorkflowStep, { type: 'task' }>;
type ApprovalStep = Extract<WorkflowStep, { type: 'approval' }>;
type EventStep = Extract<WorkflowStep, { type: 'event' }>;
type WorkStep = Extract<WorkflowStep, { type: 'work' }>;
type ParallelStep = Extract<WorkflowStep, { type: 'parallel' }>;

/** Where a step goes next: another step (or none: the run succeeds), or the run fails. */
type Next = { step: string | null } | { failure: WorkflowRunFailure };

/** A task's outcome, as `AutomationRunsService` hears it from Hephaestus. */
export interface WorkflowTaskOutcome {
  taskId: string;
  outcome: 'succeeded' | 'failed' | 'paused';
  failureReason: string | null;
  primaryArtifactId: string | null;
}

/**
 * Running workflows (docs/workflows.md, Running): Kairos's own engine, on
 * its database. A run is started by an automation (`start`, in the
 * automation run's transaction) and runs steps until one has to wait: a
 * task step's `task.create` (its idempotency key the step run's ID), a
 * wait's or an approval's `wakeAt`, an event step's event. Branches and ends run at once. What a
 * step waits for moves it on, each in a transaction with the run locked:
 * Hephaestus's answers and outcomes, `WorkflowRunner` for the time, and
 * people deciding approvals.
 */
@Injectable()
export class WorkflowRunsService {
  private readonly logger = new Logger(WorkflowRunsService.name);

  constructor(
    @InjectRepository(WorkflowRunEntity)
    private readonly runs: Repository<WorkflowRunEntity>,
    @InjectRepository(WorkflowStepRunEntity)
    private readonly stepRuns: Repository<WorkflowStepRunEntity>,
    private readonly workflows: WorkflowsService,
    private readonly mapper: WorkflowMapper,
    private readonly domainEvents: DomainEvents,
    private readonly events: KairosEvents,
    private readonly cancellations: WorkflowTaskCancellations,
  ) {}

  async list(
    organizationId: string,
    projectId: string,
    workflowId: string,
    query: PageRequest & { status?: ApiTypes.WorkflowRunStatus },
  ): Promise<Page<ApiTypes.WorkflowRunResponse>> {
    await this.workflows.assertExists(organizationId, projectId, workflowId);
    const { status, ...page } = query;
    const entities = await findPage(
      this.runs,
      {
        where: { workflowId, ...(status ? { status } : {}) },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toRunResponse(entity));
  }

  async get(
    organizationId: string,
    projectId: string,
    workflowId: string,
    runId: string,
  ): Promise<Detail> {
    return this.detail(
      await this.load(organizationId, projectId, workflowId, runId),
    );
  }

  /**
   * Starts the workflow's published version, in the caller's transaction
   * (an automation run's, or a start by hand): the run's ID, or why it
   * can't start (none published, archived, gone), which an automation run
   * records as `rejected`.
   */
  async start(
    workflowId: string,
    run: NewRun,
  ): Promise<
    { runId: string } | { rejection: { code: string; message: string } }
  > {
    const startable = await this.workflows.startable(
      run.organizationId,
      run.projectId,
      workflowId,
    );
    if ('rejection' in startable) return startable;
    const now = new Date();
    const entity = this.mapper.toRunEntity(startable.version, run, now);
    await this.runs.insert(entity);
    await this.events.emit({
      eventType: 'workflow-run.started',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: {
        runId: entity.id,
        workflowId: entity.workflowId,
        workflowVersionId: entity.workflowVersionId,
        automationId: entity.automationId,
        automationRunId: entity.automationRunId,
        startedBy: entity.startedBy,
        workItemId: entity.workItemId,
      },
    });
    const { definition } = startable.version;
    await this.proceed(entity, definition, { step: definition.start }, now);
    this.logger.log(
      `Workflow ${workflowId} v${entity.workflowVersionNumber} started (run ${entity.id}, ${run.automationRunId ? `automation run ${run.automationRunId}` : `by ${run.startedBy}`})`,
    );
    return { runId: entity.id };
  }

  /**
   * Starts a run by hand (docs/workflows.md, Starting by hand): its
   * `inputs` as `trigger.input.*`, its tasks as the service account named,
   * or the workflow's own (made now if it has none, outside a transaction,
   * with the caller's token).
   */
  async startByHand(
    organizationId: string,
    projectId: string,
    workflowId: string,
    request: ApiTypes.StartWorkflowRunRequest,
    callerToken: string,
    startedBy: string,
  ): Promise<Detail> {
    await this.workflows.assertStartable(organizationId, projectId, workflowId);
    const serviceAccountId =
      request.serviceAccountId ??
      (await this.workflows.ownServiceAccount(
        organizationId,
        projectId,
        workflowId,
        callerToken,
      ));
    return this.startNow(workflowId, {
      organizationId,
      projectId,
      automationId: null,
      automationRunId: null,
      startedBy,
      workContext: null,
      serviceAccountId,
      repositoryLinkId: request.repositoryLinkId ?? null,
      context: [],
      maxActiveTasks: null,
      fields: inputFieldsOf(request.inputs ?? {}),
      fromIssue: false,
    });
  }

  @Transactional()
  private async startNow(workflowId: string, run: NewRun): Promise<Detail> {
    const started = await this.start(workflowId, run);
    if ('rejection' in started) {
      // Archived or unpublished since `assertStartable`, or gone.
      switch (started.rejection.code) {
        case 'WORKFLOW_ARCHIVED':
          throw new WorkflowArchivedError(workflowId);
        case 'WORKFLOW_NOT_PUBLISHED':
          throw new WorkflowNotPublishedError(workflowId);
        default:
          throw new NotFoundException(started.rejection.message);
      }
    }
    return this.detail(await this.runs.findOneByOrFail({ id: started.runId }));
  }

  /** Cancels a running run: its task through `task.cancel`, its wait or approval stops. */
  @Transactional()
  async cancel(
    organizationId: string,
    projectId: string,
    workflowId: string,
    runId: string,
  ): Promise<Detail> {
    const run = await this.load(
      organizationId,
      projectId,
      workflowId,
      runId,
      true,
    );
    assertIfMatch(run.version, `Workflow run ${runId}`);
    if (run.status === 'cancelled') return this.detail(run);
    if (run.status !== 'running') {
      throw new WorkflowRunEndedError(runId, run.status);
    }
    await this.cancelRun(run, new Date());
    return this.detail(run);
  }

  /**
   * An organization asked to be deleted (`docs/deletion.md`) stops its work:
   * every running workflow run is cancelled, with the task its step waits
   * for. Cancelling the deletion doesn't bring them back.
   */
  @OnDomainEvent('polis.organization.deletion-requested')
  async onOrganizationDeletionRequested(
    event: DomainEvent<PolisEvents.OrganizationDeletionRequested>,
  ): Promise<void> {
    const organizationId = event.payload.organizationId;
    const running = await this.runs
      .createQueryBuilder('run')
      .setLock('pessimistic_write')
      .where('run.organizationId = :organizationId', { organizationId })
      .andWhere("run.status = 'running'")
      .getMany();
    const now = new Date();
    for (const run of running) await this.cancelRun(run, now);
    if (running.length > 0) {
      this.logger.log(
        `Cancelled ${running.length} workflow runs of organization ${organizationId}: it's being deleted`,
      );
    }
  }

  /** Ends a running run as cancelled, its steps still going and their tasks too (`end`). */
  private async cancelRun(run: WorkflowRunEntity, now: Date): Promise<void> {
    await this.end(run, 'cancelled', null, now);
  }

  /** Approves or rejects a waiting approval (`task:approve`, people only). */
  @Transactional()
  async decide(
    organizationId: string,
    projectId: string,
    workflowId: string,
    runId: string,
    stepRunId: string,
    decision: {
      outcome: 'approved' | 'rejected';
      decidedBy: string;
      comment: string | null;
    },
  ): Promise<Detail> {
    const run = await this.load(
      organizationId,
      projectId,
      workflowId,
      runId,
      true,
    );
    const step = await this.stepRuns.findOneBy({ id: stepRunId, runId });
    if (!step || step.type !== 'approval') {
      throw new NotFoundException(`Approval ${stepRunId} not found`);
    }
    if (run.status !== 'running' || step.status !== 'waiting') {
      throw new WorkflowStepNotWaitingError(stepRunId);
    }
    const definition = await this.workflows.definitionOf(run.workflowVersionId);
    const approval = definition.steps[step.key] as ApprovalStep;
    await this.complete(
      run,
      definition,
      step,
      decision,
      decision.outcome === 'approved'
        ? { step: approval.next ?? null }
        : approval.onRejected
          ? { step: approval.onRejected }
          : failure('APPROVAL_REJECTED', `${step.key} was rejected.`, step.key),
    );
    return this.detail(run);
  }

  /**
   * IDs of waiting steps of running runs whose wait, approval or event
   * timeout is due at `now` (`WorkflowRunner`): several per run when its
   * branches run in parallel.
   */
  async due(now: Date, limit: number): Promise<string[]> {
    const due = await this.stepRuns
      .createQueryBuilder('step')
      .select('step.id', 'id')
      .innerJoin(WorkflowRunEntity, 'run', 'run.id = step.runId')
      .where("step.status = 'waiting'")
      .andWhere('step.wakeAt <= :now', { now })
      .andWhere("run.status = 'running'")
      .orderBy('step.wakeAt', 'ASC')
      .addOrderBy('step.id', 'ASC')
      .limit(limit)
      .getRawMany<{ id: string }>();
    return due.map((step) => step.id);
  }

  /**
   * A due step's wait ends, or its approval or event times out
   * (`WorkflowRunner`, in its transaction): the run locked `SKIP LOCKED`,
   * so instances share the work. Whether it was still due.
   */
  async wake(stepRunId: string, now: Date): Promise<boolean> {
    const unlocked = await this.stepRuns.findOneBy({ id: stepRunId });
    if (!unlocked) return false;
    const run = await this.runs
      .createQueryBuilder('run')
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .where('run.id = :runId', { runId: unlocked.runId })
      .andWhere("run.status = 'running'")
      .getOne();
    if (!run) return false;
    const step = await this.stepRuns.findOneByOrFail({ id: stepRunId });
    if (step.status !== 'waiting' || !step.wakeAt || step.wakeAt > now) {
      return false;
    }
    const definition = await this.workflows.definitionOf(run.workflowVersionId);
    const defined = definition.steps[step.key];
    if (defined.type === 'wait') {
      await this.complete(
        run,
        definition,
        step,
        { outcome: 'elapsed' },
        {
          step: defined.next ?? null,
        },
        now,
      );
    } else if (defined.type === 'approval') {
      await this.complete(
        run,
        definition,
        step,
        { outcome: 'timed_out', decidedBy: null, comment: null },
        defined.onTimeout
          ? { step: defined.onTimeout }
          : failure(
              'APPROVAL_TIMED_OUT',
              `Nobody decided ${step.key} in time.`,
              step.key,
            ),
        now,
      );
    } else if (defined.type === 'event') {
      await this.complete(
        run,
        definition,
        step,
        { outcome: 'timed_out', eventId: null },
        defined.onTimeout
          ? { step: defined.onTimeout }
          : failure(
              'EVENT_TIMED_OUT',
              `No ${defined.event} came for ${step.key} in time.`,
              step.key,
            ),
        now,
      );
    }
    return true;
  }

  /**
   * One of the catalogue's events came (`EventTriggersListener`, in the
   * inbox's transaction): every running run of its organization, in one of
   * its projects, whose current step waits for that event and whose
   * condition holds over its fields goes on to `next`. Any actor's event,
   * Kairos's own too: a run waits for one event, so it can't loop.
   */
  async onEvent(
    entry: CatalogueEntry,
    event: DomainEvent<unknown>,
    fields: Record<string, string>,
  ): Promise<void> {
    const projectIds = [
      ...new Set(entry.projects(event).map((project) => project.projectId)),
    ];
    if (!event.organizationId || projectIds.length === 0) return;
    const waiting = await this.stepRuns
      .createQueryBuilder('step')
      .innerJoin(WorkflowRunEntity, 'run', 'run.id = step.runId')
      .where('step.organizationId = :organizationId', {
        organizationId: event.organizationId,
      })
      .andWhere("step.status = 'waiting'")
      .andWhere('step.event = :name', { name: entry.event })
      .andWhere("run.status = 'running'")
      .andWhere('run.projectId IN (:...projectIds)', { projectIds })
      .orderBy('step.startedAt', 'ASC')
      .getMany();
    for (const candidate of waiting) {
      if (!holds(candidate.eventCondition ?? { all: [] }, fields)) continue;
      const run = await this.runs.findOne({
        where: { id: candidate.runId },
        lock: { mode: 'pessimistic_write' },
      });
      const step = await this.stepRuns.findOneByOrFail({ id: candidate.id });
      if (run?.status !== 'running' || step.status !== 'waiting') continue;
      const definition = await this.workflows.definitionOf(
        run.workflowVersionId,
      );
      const defined = definition.steps[step.key] as EventStep;
      await this.complete(
        run,
        definition,
        step,
        { ...fields, outcome: 'received', eventId: event.eventId },
        { step: defined.next ?? null },
      );
    }
  }

  /** Hephaestus created a task step's task: the step records it. */
  @OnDomainEvent('hephaestus.task.created')
  async onTaskCreated(
    event: DomainEvent<HephaestusEvents.TaskCreated>,
  ): Promise<void> {
    const step = await this.stepOfCommand(
      event.organizationId,
      event.payload.idempotencyKey,
    );
    if (!step || step.taskId) return;
    step.taskId = event.payload.taskId;
    await this.stepRuns.save(step);
    // The run was cancelled before the task was known: cancel it now.
    if (step.status === 'cancelled') {
      const run = await this.runs.findOneByOrFail({ id: step.runId });
      await this.cancelTask(run, step.taskId);
      return;
    }
    // Its cancellation overtook this event: the step ends now.
    if (await this.cancellations.take(step.organizationId, step.taskId)) {
      await this.finishTask(step.id, {
        outcome: 'cancelled',
        taskId: step.taskId,
        failureReason: null,
        primaryArtifactId: null,
      });
    }
  }

  /** Hephaestus refused a task step's command: the step failed. */
  @OnDomainEvent('hephaestus.task.create-rejected')
  async onTaskCreateRejected(
    event: DomainEvent<HephaestusEvents.TaskCreateRejected>,
  ): Promise<void> {
    const found = await this.stepOfCommand(
      event.organizationId,
      event.payload.idempotencyKey,
    );
    if (!found) return;
    await this.finishTask(found.id, {
      outcome: 'rejected',
      taskId: null,
      failureReason: event.payload.code,
      primaryArtifactId: null,
    });
  }

  /**
   * A task step's task was cancelled (by a person, or with its tree). A
   * task Kairos doesn't know yet may be a step's whose `task.created`
   * hasn't been handled: the cancellation is held for it.
   */
  @OnDomainEvent('hephaestus.task.cancelled')
  async onTaskCancelled(
    event: DomainEvent<HephaestusEvents.TaskCancelled>,
  ): Promise<void> {
    if (!event.organizationId) return;
    const step = await this.stepRuns.findOneBy({
      organizationId: event.organizationId,
      taskId: event.payload.taskId,
    });
    if (!step) {
      await this.cancellations.hold(event.organizationId, event.payload.taskId);
      return;
    }
    await this.finishTask(step.id, {
      outcome: 'cancelled',
      taskId: step.taskId,
      failureReason: null,
      primaryArtifactId: null,
    });
  }

  /**
   * A task Kairos requested ended (`AutomationRunsService`, in the event's
   * transaction): if a workflow step started it, the step goes on (a paused
   * task is still running), and the automation run that started the
   * workflow comes back for the loop rules (null for a run started by
   * hand); null when no step started it.
   */
  async onTaskOutcome(
    organizationId: string,
    outcome: WorkflowTaskOutcome,
  ): Promise<{ automationRunId: string | null } | null> {
    const step = await this.stepRuns.findOneBy({
      organizationId,
      taskId: outcome.taskId,
    });
    if (!step) return null;
    const run = await this.runs.findOneByOrFail({ id: step.runId });
    if (outcome.outcome !== 'paused') {
      await this.finishTask(step.id, {
        outcome: outcome.outcome,
        taskId: outcome.taskId,
        failureReason: outcome.failureReason,
        primaryArtifactId: outcome.primaryArtifactId,
      });
    }
    return { automationRunId: run.automationRunId };
  }

  /** Ergon made a work step's work item. */
  @OnDomainEvent('ergon.work-item.created')
  async onWorkItemCreated(
    event: DomainEvent<ErgonEvents.WorkItemCreated>,
  ): Promise<void> {
    const key = event.payload.idempotencyKey;
    if (!key) return;
    await this.finishWork(event.organizationId, key, {
      outcome: 'created',
      workItemId: event.payload.workItem.id,
      status: event.payload.workItem.status,
      failureReason: null,
    });
  }

  /** Ergon refused to make a work step's work item. */
  @OnDomainEvent('ergon.work-item.create-rejected')
  async onWorkItemCreateRejected(
    event: DomainEvent<ErgonEvents.WorkItemCreateRejected>,
  ): Promise<void> {
    await this.finishWork(event.organizationId, event.payload.idempotencyKey, {
      outcome: 'rejected',
      workItemId: null,
      status: null,
      failureReason: event.payload.code,
    });
  }

  /** Ergon moved a work step's work item (or it was already there). */
  @OnDomainEvent('ergon.work-item.transition-completed')
  async onWorkItemTransitionCompleted(
    event: DomainEvent<ErgonEvents.WorkItemTransitionCompleted>,
  ): Promise<void> {
    await this.finishWork(event.organizationId, event.payload.idempotencyKey, {
      outcome: event.payload.changed ? 'moved' : 'unchanged',
      workItemId: event.payload.workItemId,
      status: event.payload.to,
      failureReason: null,
    });
  }

  /** Ergon refused to move a work step's work item. */
  @OnDomainEvent('ergon.work-item.transition-rejected')
  async onWorkItemTransitionRejected(
    event: DomainEvent<ErgonEvents.WorkItemTransitionRejected>,
  ): Promise<void> {
    await this.finishWork(event.organizationId, event.payload.idempotencyKey, {
      outcome: 'rejected',
      workItemId: event.payload.workItemId,
      status: null,
      failureReason: event.payload.code,
    });
  }

  /**
   * The automation whose workflow run sent a work step's command (by the
   * command's `eventId`, the step run's ID), or null: an assignment it made
   * doesn't start that automation again.
   */
  async automationOfCommand(
    organizationId: string,
    commandId: string,
  ): Promise<string | null> {
    const step = await this.stepOfCommand(organizationId, commandId, 'work');
    if (!step) return null;
    const run = await this.runs.findOneBy({ id: step.runId });
    return run?.automationId ?? null;
  }

  /** Ergon assigned someone to a work step's work item (or they held it already). */
  @OnDomainEvent('ergon.work-item.assign-completed')
  async onWorkItemAssignCompleted(
    event: DomainEvent<ErgonEvents.WorkItemAssignCompleted>,
  ): Promise<void> {
    await this.finishWork(event.organizationId, event.payload.idempotencyKey, {
      outcome: event.payload.changed ? 'assigned' : 'unchanged',
      workItemId: event.payload.workItemId,
      assignmentId: event.payload.assignmentId,
      failureReason: null,
    });
  }

  /** Ergon refused to assign someone to a work step's work item. */
  @OnDomainEvent('ergon.work-item.assign-rejected')
  async onWorkItemAssignRejected(
    event: DomainEvent<ErgonEvents.WorkItemAssignRejected>,
  ): Promise<void> {
    await this.finishWork(event.organizationId, event.payload.idempotencyKey, {
      outcome: 'rejected',
      workItemId: event.payload.workItemId,
      assignmentId: null,
      failureReason: event.payload.code,
    });
  }

  /** The step run a command was for, by its idempotency key; null for other commands. */
  private async stepOfCommand(
    organizationId: string | null,
    key: string,
    type: 'task' | 'work' = 'task',
  ): Promise<WorkflowStepRunEntity | null> {
    if (!organizationId || !/^[0-9a-f-]{36}$/i.test(key)) return null;
    return this.stepRuns.findOneBy({ id: key, organizationId, type });
  }

  /**
   * Ergon answered a work step's command: with the run locked, it goes on
   * to `next`, or after a refusal to `onFailure`. Answers to other
   * commands (or a step no longer running) change nothing.
   */
  private async finishWork(
    organizationId: string | null,
    key: string,
    result: StepResult,
  ): Promise<void> {
    const unlocked = await this.stepOfCommand(organizationId, key, 'work');
    if (!unlocked) return;
    const run = await this.runs.findOne({
      where: { id: unlocked.runId },
      lock: { mode: 'pessimistic_write' },
    });
    const step = await this.stepRuns.findOneByOrFail({ id: unlocked.id });
    if (!run || run.status !== 'running' || step.status !== 'running') return;
    const definition = await this.workflows.definitionOf(run.workflowVersionId);
    const work = definition.steps[step.key] as WorkStep;
    await this.complete(
      run,
      definition,
      step,
      result,
      result.outcome !== 'rejected'
        ? { step: work.next ?? null }
        : work.onFailure
          ? { step: work.onFailure }
          : failure(
              'STEP_FAILED',
              `Ergon refused ${step.key} (${result.failureReason}).`,
              step.key,
            ),
    );
  }

  /** A task step's task ended: with the run locked, it goes on to `next` or `onFailure`. */
  private async finishTask(
    stepRunId: string,
    result: StepResult,
  ): Promise<void> {
    const unlocked = await this.stepRuns.findOneByOrFail({ id: stepRunId });
    const run = await this.runs.findOne({
      where: { id: unlocked.runId },
      lock: { mode: 'pessimistic_write' },
    });
    const step = await this.stepRuns.findOneByOrFail({ id: stepRunId });
    if (!run || run.status !== 'running' || step.status !== 'running') return;
    const definition = await this.workflows.definitionOf(run.workflowVersionId);
    const task = definition.steps[step.key] as TaskStep;
    await this.complete(
      run,
      definition,
      step,
      result,
      result.outcome === 'succeeded'
        ? { step: task.next ?? null }
        : task.onFailure
          ? { step: task.onFailure }
          : failure(
              'STEP_FAILED',
              `${step.key}'s task ${result.outcome}${result.failureReason ? ` (${result.failureReason})` : ''}.`,
              step.key,
            ),
    );
  }

  /** A step's result recorded, then on to what's next (the run locked). */
  private async complete(
    run: WorkflowRunEntity,
    definition: WorkflowDefinition,
    step: WorkflowStepRunEntity,
    result: StepResult,
    next: Next,
    now = new Date(),
  ): Promise<void> {
    step.status = 'completed';
    step.result = result;
    step.endedAt = now;
    await this.stepRuns.save(step);
    run.results = { ...run.results, [step.key]: result };
    if ('failure' in next) {
      await this.laneEnded(run, definition, laneOf(step), next.failure, now);
      return;
    }
    await this.proceed(run, definition, next, now, laneOf(step));
  }

  /**
   * Runs steps from `next` on one path (the main path, or a parallel
   * step's branch) until one waits or the path ends, then saves the run
   * (its revision moved on). A path that ends goes to `laneEnded`.
   */
  private async proceed(
    run: WorkflowRunEntity,
    definition: WorkflowDefinition,
    next: { step: string | null },
    now: Date,
    lane: StepLane = MAIN_PATH,
  ): Promise<void> {
    let key = next.step;
    for (;;) {
      if (key === null) {
        await this.laneEnded(run, definition, lane, null, now);
        return;
      }
      if (run.stepCount >= MAX_STEP_RUNS) {
        await this.end(
          run,
          'failed',
          {
            code: 'STEP_LIMIT_REACHED',
            message: `The run reached ${MAX_STEP_RUNS} steps.`,
            stepKey: key,
          },
          now,
        );
        return;
      }
      const step = definition.steps[key];
      run.stepCount += 1;
      const stepRun = this.mapper.toStepRunEntity(
        run,
        key,
        step.type,
        now,
        lane,
      );
      if (lane.parentStepRunId === null) {
        run.currentStep = key;
        run.currentStepRunId = stepRun.id;
      }
      const scope = scopeOf(run);
      switch (step.type) {
        case 'task': {
          if (step.task && !(step.task.agentId ?? run.workContext?.agentId)) {
            // No agent named, and no work assigned to one: refused at once.
            const result: StepResult = {
              outcome: 'rejected',
              taskId: null,
              failureReason: 'AGENT_REQUIRED',
              primaryArtifactId: null,
            };
            await this.record(run, stepRun, result, now);
            if (step.onFailure) {
              key = step.onFailure;
              continue;
            }
            await this.laneEnded(
              run,
              definition,
              lane,
              {
                code: 'STEP_FAILED',
                message: `${key} names no agent, and no work was assigned to one.`,
                stepKey: key,
              },
              now,
            );
            return;
          }
          await this.stepRuns.insert(stepRun);
          await this.domainEvents.send<TaskCreate>('hephaestus', {
            eventId: stepRun.id,
            eventType: 'task.create',
            aggregateId: stepRun.id,
            aggregateVersion: 1,
            organizationId: run.organizationId,
            projectId: run.projectId,
            payload: taskCreate(run, step, scope),
          });
          await this.save(run, now);
          return;
        }
        case 'work': {
          const command = workCommand(run, step, scope, key);
          if ('refused' in command) {
            // Nothing to send: no work item to move, or not an ID.
            await this.record(
              run,
              stepRun,
              {
                outcome: 'rejected',
                workItemId: null,
                status: null,
                failureReason: command.refused,
              },
              now,
            );
            if (step.onFailure) {
              key = step.onFailure;
              continue;
            }
            await this.laneEnded(
              run,
              definition,
              lane,
              { code: 'STEP_FAILED', message: command.message, stepKey: key },
              now,
            );
            return;
          }
          await this.stepRuns.insert(stepRun);
          await this.domainEvents.send('ergon', {
            eventId: stepRun.id,
            eventType: command.eventType,
            aggregateId: stepRun.id,
            aggregateVersion: 1,
            organizationId: run.organizationId,
            projectId: run.projectId,
            payload: command.payload,
          });
          await this.save(run, now);
          return;
        }
        case 'wait':
        case 'approval': {
          const wait =
            step.type === 'wait' ? step.duration : (step.timeout ?? null);
          stepRun.status = 'waiting';
          stepRun.wakeAt = wait
            ? new Date(now.getTime() + durationMs(wait)!)
            : null;
          await this.stepRuns.insert(stepRun);
          await this.save(run, now);
          if (step.type === 'approval') {
            await this.events.emit({
              eventType: 'workflow-run.approval-requested',
              aggregateId: run.id,
              aggregateVersion: run.version,
              organizationId: run.organizationId,
              projectId: run.projectId,
              payload: {
                runId: run.id,
                workflowId: run.workflowId,
                automationId: run.automationId,
                stepRunId: stepRun.id,
                stepKey: key,
                title: renderText(step.title, scope),
                timeoutAt: stepRun.wakeAt?.toISOString() ?? null,
              },
            });
          }
          return;
        }
        case 'event': {
          stepRun.status = 'waiting';
          stepRun.event = step.event;
          stepRun.eventCondition = step.when
            ? fillCondition(step.when, scope)
            : null;
          stepRun.wakeAt = step.timeout
            ? new Date(now.getTime() + durationMs(step.timeout)!)
            : null;
          await this.stepRuns.insert(stepRun);
          await this.save(run, now);
          return;
        }
        case 'branch': {
          const chosen = step.cases.find((entry) => holds(entry.when, scope));
          await this.record(
            run,
            stepRun,
            {
              outcome: chosen ? 'matched' : 'otherwise',
            },
            now,
          );
          key = chosen ? chosen.next : (step.otherwise ?? null);
          continue;
        }
        case 'end': {
          await this.record(run, stepRun, { outcome: step.outcome }, now);
          await this.laneEnded(
            run,
            definition,
            lane,
            step.outcome === 'failed'
              ? {
                  code: 'END',
                  message: step.message || `Ended at ${key}.`,
                  stepKey: key,
                }
              : null,
            now,
          );
          return;
        }
        case 'parallel': {
          await this.startBranches(run, definition, step, stepRun, now);
          return;
        }
      }
    }
  }

  /**
   * A parallel step starts its branches, one after another in this
   * transaction, each running until it waits or ends. One that decides
   * the step (an `any` branch done at once, an `all` branch failing at
   * once) stops the rest from starting: they're cancelled with it.
   */
  private async startBranches(
    run: WorkflowRunEntity,
    definition: WorkflowDefinition,
    step: ParallelStep,
    stepRun: WorkflowStepRunEntity,
    now: Date,
  ): Promise<void> {
    stepRun.status = 'waiting';
    stepRun.branches = step.branches.map((key) => ({
      key,
      status: 'running',
    }));
    await this.stepRuns.insert(stepRun);
    for (const branch of step.branches) {
      const parallel = await this.stepRuns.findOneByOrFail({ id: stepRun.id });
      if (parallel.status !== 'waiting' || run.status !== 'running') return;
      await this.proceed(run, definition, { step: branch }, now, {
        parentStepRunId: stepRun.id,
        branch,
      });
    }
  }

  /**
   * A path ended: succeeded (`failed` null) or with a failure. The main
   * path ends the run. A branch records how it went on its parallel step,
   * which goes on when that decides it: with `join: all`, every branch
   * succeeded (`next`) or one failed (`onFailure`, else its failure fails
   * the path the parallel step is on); with `any`, one succeeded or all
   * failed. The other branches' steps still going are then cancelled.
   */
  private async laneEnded(
    run: WorkflowRunEntity,
    definition: WorkflowDefinition,
    lane: StepLane,
    failed: WorkflowRunFailure | null,
    now: Date,
  ): Promise<void> {
    if (lane.parentStepRunId === null) {
      await this.end(run, failed ? 'failed' : 'succeeded', failed, now);
      return;
    }
    const parallel = await this.stepRuns.findOneByOrFail({
      id: lane.parentStepRunId,
    });
    if (parallel.status !== 'waiting') {
      await this.save(run, now);
      return;
    }
    const branches: BranchState[] = (parallel.branches ?? []).map((branch) =>
      branch.key === lane.branch
        ? {
            ...branch,
            status: failed ? 'failed' : 'succeeded',
            failure: failed,
          }
        : branch,
    );
    const defined = definition.steps[parallel.key] as ParallelStep;
    const decided =
      (defined.join ?? 'all') === 'all'
        ? failed
          ? 'failed'
          : branches.every((branch) => branch.status === 'succeeded')
            ? 'succeeded'
            : null
        : !failed
          ? 'succeeded'
          : branches.every((branch) => branch.status === 'failed')
            ? 'failed'
            : null;
    if (decided === null) {
      parallel.branches = branches;
      await this.stepRuns.save(parallel);
      await this.save(run, now);
      return;
    }
    parallel.branches = branches.map((branch) =>
      branch.status === 'running'
        ? { ...branch, status: 'cancelled' as const }
        : branch,
    );
    await this.cancelSteps(run, { parentStepRunId: parallel.id }, now);
    await this.complete(
      run,
      definition,
      parallel,
      { outcome: decided, branch: lane.branch },
      decided === 'succeeded'
        ? { step: defined.next ?? null }
        : defined.onFailure
          ? { step: defined.onFailure }
          : { failure: failed! },
      now,
    );
  }

  /**
   * Cancels a run's steps still going (running or waiting): all of them,
   * or a parallel step's branches' (`parentStepRunId`), with their tasks
   * (`task.cancel`) and, for a parallel step, its own branches' steps.
   */
  private async cancelSteps(
    run: WorkflowRunEntity,
    which: { parentStepRunId?: string },
    now: Date,
  ): Promise<void> {
    const going = await this.stepRuns.find({
      where: [
        { runId: run.id, status: 'running', ...which },
        { runId: run.id, status: 'waiting', ...which },
      ],
    });
    for (const step of going) {
      step.status = 'cancelled';
      step.endedAt = now;
      if (step.branches) {
        step.branches = step.branches.map((branch) =>
          branch.status === 'running'
            ? { ...branch, status: 'cancelled' as const }
            : branch,
        );
      }
      await this.stepRuns.save(step);
      if (step.taskId) await this.cancelTask(run, step.taskId);
      if (step.type === 'parallel' && which.parentStepRunId !== undefined) {
        await this.cancelSteps(run, { parentStepRunId: step.id }, now);
      }
    }
  }

  /** A step that's done at once (branch, end). */
  private async record(
    run: WorkflowRunEntity,
    stepRun: WorkflowStepRunEntity,
    result: StepResult,
    now: Date,
  ): Promise<void> {
    stepRun.status = 'completed';
    stepRun.result = result;
    stepRun.endedAt = now;
    await this.stepRuns.insert(stepRun);
    run.results = { ...run.results, [stepRun.key]: result };
  }

  private async end(
    run: WorkflowRunEntity,
    status: 'succeeded' | 'failed' | 'cancelled',
    failed: WorkflowRunFailure | null,
    now: Date,
  ): Promise<void> {
    await this.cancelSteps(run, {}, now);
    run.status = status;
    run.failure = failed;
    run.currentStep = null;
    run.currentStepRunId = null;
    run.endedAt = now;
    await this.save(run, now);
    await this.events.emit({
      eventType: 'workflow-run.ended',
      aggregateId: run.id,
      aggregateVersion: run.version,
      organizationId: run.organizationId,
      projectId: run.projectId,
      payload: {
        runId: run.id,
        workflowId: run.workflowId,
        status,
        failureCode: failed?.code ?? null,
      },
    });
    this.logger.log(
      `Workflow run ${run.id} ${status}${failed ? ` (${failed.code}: ${failed.message})` : ''}`,
    );
  }

  private async save(run: WorkflowRunEntity, now: Date): Promise<void> {
    run.version += 1;
    run.updatedAt = now;
    await this.runs.save(run);
  }

  private async cancelTask(
    run: WorkflowRunEntity,
    taskId: string,
  ): Promise<void> {
    await this.domainEvents.send<HephaestusEvents.TaskCancel>('hephaestus', {
      eventId: uuidv7(),
      eventType: 'task.cancel',
      aggregateId: taskId,
      aggregateVersion: 1,
      organizationId: run.organizationId,
      projectId: run.projectId,
      payload: { taskId, reason: `workflow run ${run.id} cancelled` },
    });
  }

  private async detail(run: WorkflowRunEntity): Promise<Detail> {
    const steps = await this.stepRuns.find({
      where: { runId: run.id },
      order: { sequence: 'ASC' },
    });
    return this.mapper.toRunDetail(run, steps);
  }

  private async load(
    organizationId: string,
    projectId: string,
    workflowId: string,
    runId: string,
    lock = false,
  ): Promise<WorkflowRunEntity> {
    const run = await this.runs.findOne({
      where: { id: runId, workflowId, organizationId, projectId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!run) throw new NotFoundException(`Workflow run ${runId} not found`);
    return run;
  }
}

function failure(code: string, message: string, stepKey: string): Next {
  return { failure: { code, message, stepKey } };
}

/**
 * A task step's `task.create`: its texts filled in from the run's scope (the
 * issue's title left for Hephaestus's untrusted inputs), run as the run's
 * service account, in its repository link unless the step says not to, with
 * the automation's pinned knowledge and limit.
 */
export function taskCreate(
  run: WorkflowRunEntity,
  step: TaskStep,
  scope: Scope,
): TaskCreate {
  const limit = run.automationId
    ? concurrencyLimit(run.automationId, run.maxActiveTasks)
    : null;
  const common = {
    serviceAccountId: run.serviceAccountId,
    ...(step.workInRepository !== false && run.repositoryLinkId
      ? { repository: { linkId: run.repositoryLinkId } }
      : {}),
    ...(step.reviewArtifactKinds?.length
      ? { review: { artifactKinds: step.reviewArtifactKinds } }
      : {}),
    ...(limit ? { concurrencyLimit: limit } : {}),
    ...(run.fromIssue
      ? { untrustedInputs: untrustedInputsOf(run.fields) }
      : {}),
    ...(run.context.length > 0 ? { context: run.context } : {}),
  };
  if (step.task) {
    const agentId = (step.task.agentId ?? run.workContext?.agentId)!;
    return {
      automationId: run.automationId,
      task: {
        agentId,
        title: renderText(step.task.title, scope).slice(0, 200),
        description: renderText(step.task.instructions, scope),
        ...common,
        ...(run.workContext
          ? { workContext: workContextOf(run, run.workContext, agentId) }
          : {}),
      },
    };
  }
  const template = step.template!;
  return {
    automationId: run.automationId,
    template: {
      templateId: template.templateId,
      ...(template.version ? { version: template.version } : {}),
      ...(run.workContext
        ? {
            workContext: workContextOf(
              run,
              run.workContext,
              run.workContext.agentId,
            ),
          }
        : {}),
      inputs: Object.fromEntries(
        Object.entries(template.inputs ?? {}).map(([name, value]) => [
          name,
          renderText(value, scope),
        ]),
      ),
      ...common,
    },
  };
}

/** A start by hand's inputs as the run's fields (`trigger.input.<name>`). */
export function inputFieldsOf(
  inputs: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(inputs).map(([name, value]) => [`input.${name}`, value]),
  );
}

/**
 * Hephaestus's `workContext` for a task of a run Ergon's work started:
 * the work item, and the agent the task runs (Ergon follows its tasks).
 */
function workContextOf(
  run: WorkflowRunEntity,
  work: WorkflowRunWorkContext,
  agentId: string,
) {
  return {
    workItemId: work.workItemId,
    organizationId: run.organizationId,
    agentId,
    departmentId: work.departmentId,
    teamId: work.teamId,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What a work step sends Ergon, or why it can't send anything. */
type WorkCommand =
  | {
      eventType: 'work-item.create';
      payload: ErgonEvents.WorkItemCreate;
    }
  | {
      eventType: 'work-item.transition';
      payload: ErgonEvents.WorkItemTransition;
    }
  | {
      eventType: 'work-item.assign';
      payload: ErgonEvents.WorkItemAssign;
    }
  | { refused: string; message: string };

/**
 * A work step's command (docs/workflows.md, Acting on work): its texts
 * filled in from the run's scope. `create` makes a work item in the run's
 * project (a `parentId` left empty is none); `transition` moves the work
 * item named, or the run's own, and `assign` assigns someone to it. An ID
 * that isn't one is refused here, before anything is sent.
 */
export function workCommand(
  run: WorkflowRunEntity,
  step: WorkStep,
  scope: Scope,
  key = run.currentStep ?? '',
): WorkCommand {
  if (step.create) {
    const create = step.create;
    const parentId = create.parentId
      ? renderText(create.parentId, scope).trim()
      : '';
    if (parentId && !UUID.test(parentId)) {
      return {
        refused: 'INVALID_WORK_ITEM_ID',
        message: `The parent of ${key}'s work isn't a work item's ID.`,
      };
    }
    const criteria = (create.acceptanceCriteria ?? [])
      .map((text) => renderText(text, scope).trim())
      .filter((text) => text.length > 0);
    return {
      eventType: 'work-item.create',
      payload: {
        automationId: run.automationId,
        workItem: {
          projectId: run.projectId,
          type: create.type,
          title: renderText(create.title, scope).slice(0, 300),
          ...(create.description !== undefined
            ? { description: renderText(create.description, scope) }
            : {}),
          ...(create.expectedOutcome !== undefined
            ? { expectedOutcome: renderText(create.expectedOutcome, scope) }
            : {}),
          ...(criteria.length > 0
            ? {
                acceptanceCriteria: criteria.map((description, index) => ({
                  key: `AC-${index + 1}`,
                  description: description.slice(0, 4000),
                })),
              }
            : {}),
          ...(create.priority ? { priority: create.priority } : {}),
          ...(create.status ? { status: create.status } : {}),
          ...(create.needsReview !== undefined
            ? { needsReview: create.needsReview }
            : {}),
          ...(parentId ? { parentId } : {}),
        },
      },
    };
  }
  const target = step.transition ?? step.assign!;
  const workItemId =
    target.workItemId !== undefined
      ? renderText(target.workItemId, scope).trim()
      : (run.workItemId ?? '');
  if (!workItemId) {
    return {
      refused: 'WORK_ITEM_REQUIRED',
      message: `${key} names no work item, and the run isn't for one.`,
    };
  }
  if (!UUID.test(workItemId)) {
    return {
      refused: 'INVALID_WORK_ITEM_ID',
      message: `${key}'s work item isn't a work item's ID.`,
    };
  }
  if (step.assign) {
    const { assignee, role, reason } = step.assign;
    const id = renderText(assignee.id, scope).trim();
    const versionId =
      assignee.versionId !== undefined
        ? renderText(assignee.versionId, scope).trim()
        : '';
    if (!UUID.test(id) || (versionId && !UUID.test(versionId))) {
      return {
        refused: 'INVALID_ASSIGNEE_ID',
        message: `${key}'s ${assignee.kind} isn't one's ID.`,
      };
    }
    return {
      eventType: 'work-item.assign',
      payload: {
        automationId: run.automationId,
        workItemId,
        assignee: {
          kind: assignee.kind,
          id,
          ...(versionId ? { versionId } : {}),
        },
        role: role ?? 'responsible',
        ...(reason !== undefined
          ? { reason: renderText(reason, scope).slice(0, 2000) }
          : {}),
      },
    };
  }
  const transition = step.transition!;
  return {
    eventType: 'work-item.transition',
    payload: {
      automationId: run.automationId,
      workItemId,
      action: transition.action,
      ...(transition.reason !== undefined
        ? { reason: renderText(transition.reason, scope).slice(0, 2000) }
        : {}),
    },
  };
}
