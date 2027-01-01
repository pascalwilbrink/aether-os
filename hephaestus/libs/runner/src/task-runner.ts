import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { runWithLogContext } from '@aether-os/krepis';
import { SpanStatusCode, trace } from '@opentelemetry/api';

import type { ApiTypes } from '@hephaestus/core';
import type { TaskResponse } from '@hephaestus/tasks';

import {
  AgentRuntime,
  type AgentRunInput,
  type AgentRunResult,
  type BranchConflict,
  type FailedCheck,
  type PushedCommits,
} from './agent-runtime.js';
import { BudgetExceededError } from '@hephaestus/models';

import { Housekeeping } from './housekeeping.js';
import { ExecutionPreparer } from './execution-preparer.js';
import { AgentReviewer, type ReviewInput } from './agent-reviewer.js';
import { seconds } from './execution-reaper.js';
import { ExecutionsService } from './executions.service.js';
import { executionAttributes, recordedTraceId } from './execution-tracing.js';
import type { ExecutionActivity } from './execution-activity.js';
import { RunnerFailure } from './runner.errors.js';
import { BranchConflictError, type Checkout } from './repository-checkouts.js';
import { RUNNER_OPTIONS, type RunnerOptions } from './runner.options.js';
import type { Sandbox } from './sandbox-provisioner.js';
import { Verifier } from './verifier.js';

/** Hephaestus's own spans (no-ops while no OpenTelemetry SDK runs). */
const tracer = trace.getTracer('hephaestus');

/** Earlier reviews a reviewing agent is told about. */
const MAX_EARLIER_REVIEWS = 3;

/** Why the runner stops an execution before it ends by itself. */
type StopReason =
  'cancelled' | 'timeout' | 'provisioning-timeout' | 'lost' | 'interrupted';

class Stopped extends Error {
  constructor(readonly reason: StopReason) {
    super(`Stopped: ${reason}`);
  }
}

interface Running {
  taskId: string;
  controller: AbortController;
  done: Promise<void>;
}

/**
 * Runs queued tasks (docs/tasks.md, Task lifecycle), in every Hephaestus
 * instance at once. Each poll it ends stale executions (`ExecutionReaper`),
 * then claims tasks while it has room (`RUNNER_MAX_EXECUTIONS`) and runs
 * each in its own execution:
 *
 * 1. a task token for the task's service account (Pistis), the pinned agent
 *    version, and a sandbox if the version needs one (`provisioning`);
 * 2. the agent runtime, until it finishes, fails, or is stopped (`running`);
 * 3. the result: success, `agent_failed`, or an infrastructure failure
 *    retried with backoff (`ExecutionsService`); the sandbox is destroyed.
 *
 * While executions run, a heartbeat keeps them alive and notices cancelled
 * tasks; timeouts and cancellation abort the runtime's signal and give it
 * `RUNNER_STOP_GRACE_MS` before abandoning it. On shutdown, running
 * executions are interrupted and their tasks requeued.
 */
@Injectable()
export class TaskRunner
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  /** This instance, as recorded on its executions. */
  readonly id = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

  private readonly logger = new Logger(TaskRunner.name);
  private readonly running = new Map<string, Running>();
  private polling: NodeJS.Timeout | undefined;
  private beating: NodeJS.Timeout | undefined;
  private ticking: Promise<void> | undefined;
  private stopping = false;

  constructor(
    @Inject(RUNNER_OPTIONS) private readonly options: RunnerOptions,
    private readonly executions: ExecutionsService,
    private readonly preparer: ExecutionPreparer,
    private readonly runtime: AgentRuntime,
    private readonly verifier: Verifier,
    private readonly reviewer: AgentReviewer,
    private readonly housekeeping: Housekeeping,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.options.enabled) {
      return;
    }
    this.polling = setInterval(() => {
      this.tick().catch((error: unknown) =>
        this.logger.error(`Runner poll failed: ${String(error)}`),
      );
    }, this.options.pollIntervalMs);
    this.beating = setInterval(() => {
      this.heartbeat().catch((error: unknown) =>
        this.logger.error(`Heartbeat failed: ${String(error)}`),
      );
    }, this.options.heartbeatIntervalMs);
    this.logger.log(`Runner ${this.id} started`);
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    clearInterval(this.polling);
    clearInterval(this.beating);
    await this.ticking;
    for (const execution of this.running.values()) {
      execution.controller.abort(new Stopped('interrupted'));
    }
    await this.drain();
  }

  /**
   * One round: end stale executions, then start what fits. Overlapping
   * calls share the round in progress.
   */
  tick(): Promise<void> {
    this.ticking ??= this.round().finally(() => {
      this.ticking = undefined;
    });
    return this.ticking;
  }

  /** Keeps this instance's executions alive; stops cancelled or lost ones. */
  async heartbeat(): Promise<void> {
    for (const [executionId, execution] of this.running) {
      const { active, taskStatus } =
        await this.executions.heartbeat(executionId);
      if (!active) {
        execution.controller.abort(new Stopped('lost'));
      } else if (taskStatus === 'cancelled') {
        execution.controller.abort(new Stopped('cancelled'));
      }
    }
  }

  /** Waits for every execution this instance is running to end. */
  async drain(): Promise<void> {
    await Promise.allSettled(
      [...this.running.values()].map((execution) => execution.done),
    );
  }

  /** The executions this instance is running (tests, diagnostics). */
  get activeExecutions(): number {
    return this.running.size;
  }

  private async round(): Promise<void> {
    // Outside executions: stale ones to end, pull requests to open, branches to delete, paused
    // tasks whose budgets have room again.
    await this.housekeeping.run();
    while (!this.stopping && this.running.size < this.options.maxExecutions) {
      const claimed = await this.executions.claim(this.id);
      if (!claimed) {
        return;
      }
      this.launch(claimed.task, claimed.executionId);
    }
  }

  private launch(task: TaskResponse, executionId: string): void {
    const controller = new AbortController();
    const done = this.execute(task, executionId, controller)
      .catch((error: unknown) =>
        this.logger.error(
          `Execution ${executionId} of task ${task.id} could not be recorded: ${String(error)}`,
        ),
      )
      .finally(() => this.running.delete(executionId));
    this.running.set(executionId, { taskId: task.id, controller, done });
  }

  private execute(
    task: TaskResponse,
    executionId: string,
    controller: AbortController,
  ): Promise<void> {
    // Every line logged during the execution carries its task and tenant.
    return runWithLogContext(
      {
        organizationId: task.organizationId,
        projectId: task.projectId,
        taskId: task.id,
        executionId,
      },
      () => this.executeTraced(task, executionId, controller),
    );
  }

  /**
   * Each execution is a trace of its own (a root span, `task.execution`):
   * its preparation, the agent's runs (Mastra's spans, model and tool
   * calls), verification and delivery of commits, with the tenant, task and
   * agent version on it. The execution records its trace ID.
   */
  private executeTraced(
    task: TaskResponse,
    executionId: string,
    controller: AbortController,
  ): Promise<void> {
    return tracer.startActiveSpan(
      'task.execution',
      { root: true, attributes: executionAttributes(task, executionId) },
      async (span) => {
        try {
          const traceId = recordedTraceId(span.spanContext());
          if (traceId) {
            await this.executions.recordTrace(executionId, traceId);
          }
          await this.executeInSpan(task, executionId, controller);
        } finally {
          span.end();
        }
      },
    );
  }

  private async executeInSpan(
    task: TaskResponse,
    executionId: string,
    controller: AbortController,
  ): Promise<void> {
    const { signal } = controller;
    const stopAfter = (ms: number, reason: StopReason) => {
      const timer = setTimeout(() => controller.abort(new Stopped(reason)), ms);
      timer.unref();
      return timer;
    };
    const timers = [
      stopAfter(this.options.provisioningTimeoutMs, 'provisioning-timeout'),
    ];
    let sandbox: Sandbox | null = null;
    let checkout: Checkout | null = null;
    let token: string | null = null;
    // What people follow in Iris (docs/tasks.md, Activity).
    const activity = this.executions.activityFor(executionId);
    activity.log(
      `Execution started (attempt ${task.attempt}${task.repository ? ', in a repository' : ''})`,
    );

    try {
      await this.untilStopped(this.preparer.assertBudget(task), signal);
      const agentVersion = await this.untilStopped(
        this.preparer.agentVersion(task),
        signal,
      );
      // A routine's command checks get a sandbox of their own (runAndVerify).
      if (
        task.acceptanceCriteria.some(({ check }) => check.type === 'command') &&
        !agentVersion.runtime.sandboxRequired &&
        agentVersion.runtime.engine !== 'routine'
      ) {
        throw new RunnerFailure(
          "Command checks run in the task's sandbox, and its agent version runs without one (runtime.sandboxRequired)",
          'infrastructure',
          false,
        );
      }
      token = await this.untilStopped(this.preparer.token(task), signal);
      sandbox = await this.untilStopped(
        this.preparer.sandbox(task, executionId, agentVersion, signal),
        signal,
      );
      activity.log(
        agentVersion.runtime.sandboxRequired
          ? 'Sandbox ready'
          : 'No sandbox: this agent version runs without one',
      );
      // A routine works in the repository itself (docs/routines.md).
      checkout =
        agentVersion.runtime.engine === 'routine'
          ? null
          : await this.untilStopped(
              this.preparer.checkout(task, token, sandbox),
              signal,
            );
      // The scaffold goes in before the input files (docs/archeion.md).
      const scaffold = await this.untilStopped(
        this.preparer.scaffold(task, token, sandbox, checkout),
        signal,
      );
      if (scaffold) {
        activity.log(
          scaffold.alreadyApplied
            ? `Scaffold ${task.scaffold?.name}@${task.scaffold?.version} already committed (${scaffold.commitSha?.slice(0, 12)})`
            : `Scaffolded ${task.scaffold?.name}@${task.scaffold?.version} in ${scaffold.directory}: ${scaffold.written.length} written, ${scaffold.replaced.length} replaced, ${scaffold.skipped.length} left`,
        );
        await this.executions.recordScaffold(executionId, scaffold);
      }
      // What it worked on before a long wait, over the scaffold and before
      // the inputs (docs/tasks.md, Sandboxes across long waits).
      if (sandbox?.exec) {
        const earlier = await this.executions.keptWorkspace(task.id);
        if (earlier) {
          await this.untilStopped(
            this.preparer.restoreWorkspace(task, token, sandbox, earlier.kept),
            signal,
          );
          await this.executions.recordWorkspace(executionId, {
            restoredFrom: earlier.executionId,
          });
          activity.log(
            `Workspace restored from execution ${earlier.executionId} (${earlier.kept.sizeBytes} bytes)`,
          );
        }
      }
      // A routine has no sandbox: it downloads its files (docs/routines.md).
      const { inputFiles, inputArtifacts, linkedFiles } =
        await this.untilStopped(
          this.preparer.inputs(task, token, sandbox, {
            links: agentVersion.runtime.engine === 'routine',
          }),
          signal,
        );
      for (const file of linkedFiles) {
        activity.log(
          `Input file ${file.fileName} (${file.fileId}) for the routine to download`,
        );
      }
      for (const artifact of inputArtifacts) {
        activity.log(
          `Input artifact ${artifact.title} (${artifact.kind}, ${artifact.artifactId}) from task ${artifact.taskId}${artifact.path ? ` at ${artifact.path}` : ''}`,
        );
      }
      const context = await this.untilStopped(
        this.preparer.context(task),
        signal,
      );
      if (checkout) {
        activity.log(
          `Checked out ${checkout.fullName} at ${checkout.path}, on ${checkout.branch}`,
        );
        await this.executions.recordRepository(executionId, {
          linkId: checkout.linkId,
          fullName: checkout.fullName,
          branch: checkout.branch,
          baseSha: checkout.baseSha,
          headSha: null,
          commits: null,
          uncommittedChanges: null,
          pushedSha: null,
        });
      }
      clearTimeout(timers[0]);

      const deadline = await this.executions.markRunning(
        executionId,
        sandbox?.reference ?? null,
      );
      if (!deadline) {
        return;
      }
      timers.push(stopAfter(deadline.getTime() - Date.now(), 'timeout'));
      activity.log(`Agent running (version ${agentVersion.version})`);

      const source = {
        organizationId: task.organizationId,
        projectId: task.projectId,
        taskId: task.id,
        executionId,
        agentVersionId: task.agentVersionId,
      };
      const sink: AgentRunInput['artifacts'] = {
        submit: async (artifact) => ({
          artifactId: await this.executions.recordArtifact(source, artifact),
        }),
      };
      const input: AgentRunInput = {
        // Its brief as given: outside text is marked as data in the prompt.
        task: await this.untilStopped(this.preparer.forPrompt(task), signal),
        executionId,
        agentVersion,
        sandbox,
        token,
        revisions: await this.executions.revisionRequests(task.id),
        failedChecks: [],
        planFailure: await this.executions.planFailureFor(task),
        repository: checkout && {
          fullName: checkout.fullName,
          path: checkout.path,
          branch: checkout.branch,
          startedFrom: checkout.startedFrom,
        },
        inputFiles,
        inputArtifacts,
        linkedFiles,
        scaffold,
        context,
        artifacts: sink,
        curation: this.preparer.curation(task, agentVersion, executionId, sink),
        activity,
        signal,
      };
      await this.runAndVerify(
        task,
        source,
        input,
        sandbox,
        checkout,
        deadline,
        signal,
      );
    } catch (error) {
      await this.failed(executionId, error, activity);
    } finally {
      timers.forEach(clearTimeout);
      if (sandbox && token) {
        await this.keepWorkspace(task, executionId, token, sandbox, activity);
      }
      if (checkout) {
        await this.preparer.cleanup(checkout);
      }
      // Also when provisioning was abandoned: the provisioner finds what
      // the execution left behind by its ID.
      await this.destroy(task.organizationId, executionId, sandbox);
      await activity.flush();
    }
  }

  /**
   * Runs the agent, then checks its work against the task's acceptance
   * criteria (docs/tasks.md, Verification), while its sandbox is still
   * there. Failures go back to the agent, up to `maxVerificationRounds`
   * runs; then the execution fails `verification_failed`. Then the task's
   * reviewing agent looks at it, if it has one (docs/agent-reviews.md): its
   * blocking findings go back too, counted apart (`sentBack`).
   */
  private async runAndVerify(
    task: TaskResponse,
    source: Parameters<ExecutionsService['complete']>[0],
    input: AgentRunInput,
    sandbox: Sandbox | null,
    checkout: Checkout | null,
    deadline: Date,
    signal: AbortSignal,
  ): Promise<void> {
    const { executionId } = input;
    const activity = input.activity!;
    let failedChecks: FailedCheck[] = [];
    let conflict: BranchConflict | null = null;
    let findings: ApiTypes.AgentReviewFinding[] = [];
    let sentBack = 0;
    for (let round = 1; ; round++) {
      if (round > 1) {
        const why = conflict
          ? `its commits conflict with ${conflict.branch}`
          : failedChecks.length > 0
            ? `${failedChecks.map((check) => check.key).join(', ')} failed`
            : 'the reviewing agent sent it back';
        activity.log(`Running the agent again (round ${round}): ${why}`);
      }
      const outOfRounds =
        round - sentBack >= this.options.maxVerificationRounds;
      const result: AgentRunResult = await this.untilStopped(
        this.runtime.run({ ...input, failedChecks, conflict, findings }),
        signal,
      );
      if (result.outcome === 'failed') {
        activity.log(`The agent gave up: ${result.error}`, 'error');
        return this.executions.fail(executionId, 'agent_failed', result.error);
      }
      activity.log('The agent finished; checking its work');
      if (!(await this.executions.startVerifying(source, result.summary))) {
        return this.executions.fail(
          executionId,
          'agent_failed',
          'The agent finished without an outcome (no answer, no artifacts)',
        );
      }

      const artifacts = await this.untilStopped(
        this.executions.artifactsToVerify(task.id, executionId),
        signal,
      );
      // A routine works in Anthropic's cloud: its command checks run in a
      // sandbox of ours, on what it pushed (docs/routines.md).
      const checks =
        input.agentVersion.runtime.engine === 'routine' &&
        task.acceptanceCriteria.some(({ check }) => check.type === 'command')
          ? await this.untilStopped(
              this.preparer.checksSandbox(
                task,
                executionId,
                input.agentVersion,
                input.token,
                signal,
              ),
              signal,
            )
          : null;
      if (checks) {
        activity.log(
          checks.checkout
            ? `Sandbox ready for the routine's checks, on ${checks.checkout.branch} at ${checks.checkout.baseSha.slice(0, 12)}`
            : "Sandbox ready for the routine's checks",
        );
      }
      const checkedIn = checks?.checkout ?? checkout;
      let results: ApiTypes.CriterionResult[];
      try {
        results = await this.untilStopped(
          this.verifier.verify({
            criteria: task.acceptanceCriteria,
            deliverables: task.deliverables,
            artifacts,
            sandbox: checks?.sandbox ?? sandbox,
            repository: checkedIn && {
              path: checkedIn.path,
              baseSha: checkedIn.baseSha,
            },
            pushed: result.pushed ?? null,
            judging: {
              token: input.token,
              organizationId: task.organizationId,
              projectId: task.projectId,
              executionId,
              round,
              signal,
            },
          }),
          signal,
        );
      } finally {
        if (checks) {
          await this.preparer
            .releaseChecks(task, executionId, checks.sandbox, checks.checkout)
            .catch((error: unknown) =>
              // The execution's own end destroys what's left.
              this.logger.warn(
                `Destroying the checks' sandbox failed: ${String(error)}`,
              ),
            );
        }
      }
      const failed = results.filter((r) => r.outcome === 'failed');
      activity.log(
        results.length === 0
          ? `Verification round ${round}: no acceptance criteria`
          : `Verification round ${round}: ${results.length - failed.length} of ${results.length} passed${failed.length ? ` (failed: ${failed.map((r) => r.key).join(', ')})` : ''}`,
        failed.length ? 'warn' : 'info',
      );
      const retry = failed.length > 0 && !outOfRounds;
      await this.executions.recordVerification(source, round, results, retry);

      if (failed.length === 0) {
        const back = await this.agentReview(
          {
            task,
            run: input,
            summary: result.summary,
            artifacts,
            results,
            checkout,
          },
          source,
          sandbox,
          sentBack,
          deadline,
          signal,
        );
        if (back) {
          sentBack += 1;
          findings = back;
          failedChecks = [];
          conflict = null;
          continue;
        }
        if (result.pushed) {
          await this.recordPushed(
            task,
            source,
            input,
            result.pushed,
            result.summary,
          );
        } else if (checkout && sandbox) {
          try {
            await this.deliverCommits(
              task,
              source,
              input,
              checkout,
              sandbox,
              result.summary,
              signal,
            );
          } catch (error) {
            if (!(error instanceof BranchConflictError)) {
              throw error;
            }
            if (outOfRounds) {
              // Out of rounds: the next execution starts from the branch's head.
              throw new RunnerFailure(
                `The commits still conflict with ${error.branch} after ${round} rounds; the task runs again from its head`,
                'infrastructure',
              );
            }
            // docs/git.md: the conflict goes back to the agent, and counts as a round.
            const files = await this.untilStopped(
              this.preparer.startConflictResolution(checkout, sandbox, error),
              signal,
            );
            await this.executions.returnToAgent(source, 'branch-conflict');
            conflict = { branch: error.branch, files };
            failedChecks = [];
            continue;
          }
        }
        activity.log('Completed');
        return this.executions.complete(source, result.summary, {
          kinds: task.review.artifactKinds,
          run: {
            agentId: task.agentId,
            policySetVersionId: input.agentVersion.policySetVersionId ?? null,
            topLevelTaskId: task.topLevelTaskId,
            parentTaskId: task.parentTaskId,
          },
        });
      }
      if (!retry) {
        activity.log(
          `Acceptance criteria still failing after ${round} rounds`,
          'error',
        );
        return this.executions.fail(
          executionId,
          'verification_failed',
          `Acceptance criteria still failing after ${round} rounds: ${failed.map((r) => r.key).join(', ')}`,
        );
      }
      conflict = null;
      failedChecks = failed.map((r) => ({
        key: r.key,
        description: descriptionOf(task.acceptanceCriteria, r.key),
        output: r.output,
      }));
    }
  }

  /**
   * The task's reviewing agent on a run whose checks passed
   * (docs/agent-reviews.md), kept with the execution. Its blocking findings
   * when they go back to the agent; null when the result goes on (passed,
   * not reviewed, sent back often enough, or too little of the run's time
   * left to do it again), or the task has no such agent.
   */
  private async agentReview(
    reviewed: Pick<
      ReviewInput,
      'task' | 'run' | 'summary' | 'artifacts' | 'results' | 'checkout'
    >,
    source: Parameters<ExecutionsService['complete']>[0],
    sandbox: Sandbox | null,
    sentBack: number,
    deadline: Date,
    signal: AbortSignal,
  ): Promise<ApiTypes.AgentReviewFinding[] | null> {
    const { task, run, checkout, artifacts } = reviewed;
    const { agent } = task.review;
    if (!agent?.agentVersionId) {
      return null;
    }
    const collected =
      checkout && sandbox
        ? await this.untilStopped(
            this.preparer.collect(checkout, sandbox),
            signal,
          )
        : null;
    if (!this.reviewer.applies(task, artifacts, collected?.commits ?? 0)) {
      return null;
    }
    run.activity?.log('The reviewing agent looks at the result');
    const left = () => deadline.getTime() - Date.now();
    const answer = await this.untilStopped(
      this.executions.agentReviewsOf(task.id).then((earlier) =>
        this.reviewer.review({
          ...reviewed,
          collected,
          earlier: earlier.slice(-MAX_EARLIER_REVIEWS),
          timeoutMs: Math.max(1, Math.floor(left() / 2)),
          signal,
        }),
      ),
      signal,
    );
    const blocking = answer.findings.filter((f) => f.severity === 'blocking');
    const goesBack =
      answer.outcome === 'changes_requested' &&
      sentBack < (agent.maxRounds ?? 0) &&
      left() > this.options.runTimeoutMs / 4;
    run.activity?.log(
      answer.outcome === 'passed'
        ? 'The reviewing agent found nothing blocking'
        : answer.outcome === 'not_reviewed'
          ? `Not reviewed: ${answer.reason}`
          : `The reviewing agent found ${blocking.length} blocking problem${blocking.length === 1 ? '' : 's'}: ${goesBack ? 'back to the agent' : 'a person decides'}`,
      answer.outcome === 'passed' ? 'info' : 'warn',
    );
    await this.executions.recordAgentReview(source, {
      ...answer,
      agentId: agent.agentId,
      agentVersionId: agent.agentVersionId,
      sentBack: goesBack,
    });
    return goesBack ? blocking : null;
  }

  /**
   * While the sandbox is still there: what the agent committed comes out,
   * is pushed to the task tree's branch (docs/git.md), and becomes the
   * execution's `pull_request` artifact, its outcome (in a revision run,
   * revising the one a reviewer sent back).
   */
  private async deliverCommits(
    task: TaskResponse,
    source: Parameters<ExecutionsService['complete']>[0],
    input: AgentRunInput,
    checkout: Checkout,
    sandbox: Sandbox,
    summary: string,
    signal: AbortSignal,
  ): Promise<void> {
    const collected = await this.untilStopped(
      this.preparer.collect(checkout, sandbox),
      signal,
    );
    const repository = {
      linkId: checkout.linkId,
      fullName: checkout.fullName,
      branch: checkout.branch,
      baseSha: checkout.baseSha,
      ...collected,
      pushedSha: null as string | null,
    };
    if (checkout.replay) {
      // A replay's commits stay here: the diff is its outcome.
      if (collected.commits && collected.headSha) {
        const changes = await this.preparer.changes(
          checkout,
          collected.headSha,
        );
        input.activity?.log(
          `Kept ${collected.commits} commit${collected.commits === 1 ? '' : 's'} as Changes (a replay pushes nothing)`,
        );
        await this.executions.recordPullRequest(source, {
          kind: 'text',
          format: 'plain',
          title: 'Changes',
          primary: true,
          content: changes,
          metadata: {
            baseCommit: checkout.baseSha,
            headSha: collected.headSha,
          },
        });
      }
      await this.executions.recordRepository(source.executionId, repository);
      return;
    }
    if (collected.commits && collected.headSha) {
      repository.pushedSha = await this.untilStopped(
        this.preparer.push(checkout, task, input.token, collected.headSha),
        signal,
      );
      input.activity?.log(
        `Pushed ${collected.commits} commit${collected.commits === 1 ? '' : 's'} to ${checkout.branch}`,
      );
      await this.executions.recordPullRequest(source, {
        kind: 'pull_request',
        title: task.title,
        primary: true,
        revisionOf: input.revisions.find(
          (artifact) => artifact.kind === 'pull_request',
        )?.id,
        // The task's pull request deliverable is these commits.
        deliverableKey: task.deliverables.find(
          (deliverable) => deliverable.kind === 'pull_request',
        )?.key,
        linkId: checkout.linkId,
        repository: checkout.fullName,
        branch: checkout.branch,
        baseBranch: checkout.baseBranch,
        headSha: repository.pushedSha,
        description: `${summary.trim()}\n\n---\nAether-Task: ${task.id}`,
      });
    }
    await this.executions.recordRepository(source.executionId, repository);
  }

  /**
   * Commits a run pushed to the task tree's branch itself (a Claude Code
   * routine, docs/routines.md): its `pull_request` artifact, as
   * `deliverCommits` makes for a sandbox's.
   */
  private async recordPushed(
    task: TaskResponse,
    source: Parameters<ExecutionsService['complete']>[0],
    input: AgentRunInput,
    pushed: PushedCommits,
    summary: string,
  ): Promise<void> {
    const linkId = task.repository?.linkId;
    if (!linkId) {
      return;
    }
    input.activity?.log(`The routine pushed to ${pushed.branch}`);
    await this.executions.recordRepository(source.executionId, {
      linkId,
      fullName: pushed.fullName,
      branch: pushed.branch,
      baseSha: pushed.baseSha ?? pushed.headSha,
      headSha: pushed.headSha,
      commits: null,
      uncommittedChanges: null,
      pushedSha: pushed.headSha,
    });
    await this.executions.recordPullRequest(source, {
      kind: 'pull_request',
      title: task.title,
      primary: true,
      revisionOf: input.revisions.find(
        (artifact) => artifact.kind === 'pull_request',
      )?.id,
      deliverableKey: task.deliverables.find(
        (deliverable) => deliverable.kind === 'pull_request',
      )?.key,
      linkId,
      repository: pushed.fullName,
      branch: pushed.branch,
      baseBranch: pushed.baseBranch,
      headSha: pushed.headSha,
      description: `${summary.trim()}\n\n---\nAether-Task: ${task.id}`,
    });
  }

  /** Records why an execution ended early. */
  private async failed(
    executionId: string,
    error: unknown,
    activity: ExecutionActivity,
  ): Promise<void> {
    // On the execution's span: how it ended (messages are for people, never
    // secrets). A pause for a budget or a cancellation isn't an error.
    const span = trace.getActiveSpan();
    const reason =
      error instanceof Stopped
        ? error.reason
        : error instanceof BudgetExceededError
          ? 'paused'
          : error instanceof Error
            ? error.message
            : String(error);
    span?.setAttribute('aether.execution.ended', reason.slice(0, 200));
    activity.log(
      reason === 'cancelled'
        ? 'Cancelled'
        : reason === 'paused'
          ? `Paused: ${error instanceof Error ? error.message : 'a budget ran out'}`
          : `Ended: ${reason}`,
      reason === 'cancelled' ? 'info' : reason === 'paused' ? 'warn' : 'error',
    );
    if (reason !== 'cancelled' && reason !== 'paused') {
      span?.setStatus({ code: SpanStatusCode.ERROR, message: reason });
    }
    if (error instanceof Stopped) {
      switch (error.reason) {
        case 'cancelled':
          return this.executions.cancelled(executionId);
        case 'timeout':
          return this.executions.fail(
            executionId,
            'timeout',
            `The run took longer than ${seconds(this.options.runTimeoutMs)}`,
          );
        case 'provisioning-timeout':
          return this.executions.fail(
            executionId,
            'infrastructure',
            `Provisioning took longer than ${seconds(this.options.provisioningTimeoutMs)}`,
          );
        case 'interrupted':
          return this.executions.fail(
            executionId,
            'interrupted',
            'Hephaestus shut down while it ran',
          );
        case 'lost':
          // Already ended by a reaper.
          return;
      }
    }
    if (error instanceof BudgetExceededError) {
      return this.executions.pause(executionId, error.scope, error.message);
    }
    if (error instanceof RunnerFailure) {
      return this.executions.fail(
        executionId,
        error.reason,
        error.message,
        error.retryable,
      );
    }
    this.logger.warn(`Execution ${executionId} failed: ${String(error)}`);
    return this.executions.fail(
      executionId,
      'infrastructure',
      error instanceof Error ? error.message : String(error),
    );
  }

  /**
   * Keeps the sandbox's workspace when the execution left its task waiting
   * (docs/tasks.md, Sandboxes across long waits), before the sandbox goes;
   * never throws: a workspace not kept only means starting afresh.
   */
  private async keepWorkspace(
    task: TaskResponse,
    executionId: string,
    token: string,
    sandbox: Sandbox,
    activity: ExecutionActivity,
  ): Promise<void> {
    try {
      if (!(await this.executions.leftWaiting(task.organizationId, task.id))) {
        return;
      }
      const outcome = await this.preparer.keepWorkspace(
        task,
        token,
        sandbox,
        executionId,
      );
      if (outcome.kept) {
        await this.executions.recordWorkspace(executionId, {
          kept: outcome.kept,
        });
        activity.log(
          `Workspace kept for the next execution (${outcome.kept.sizeBytes} bytes)`,
        );
      } else if (outcome.notKept) {
        await this.executions.recordWorkspace(executionId, {
          notKept: outcome.notKept,
        });
        activity.log(`Workspace not kept: ${outcome.notKept}`, 'warn');
      }
    } catch (error) {
      this.logger.warn(
        `Keeping execution ${executionId}'s workspace failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async destroy(
    organizationId: string,
    executionId: string,
    sandbox: Sandbox | null,
  ): Promise<void> {
    try {
      await this.preparer.release({
        organizationId,
        executionId,
        reference: sandbox?.reference ?? null,
      });
      if (sandbox) {
        await this.executions.sandboxDestroyed(executionId);
      }
    } catch (error) {
      // The reaper doesn't see it any more; the provisioner's own expiry
      // (workspaces) is the backstop.
      this.logger.warn(
        `Destroying the sandbox of execution ${executionId} failed: ${String(error)}`,
      );
    }
  }

  /**
   * `work`, unless the execution is stopped: then it gets the grace period
   * to wind down, and is abandoned (`Stopped`) either way.
   */
  private async untilStopped<T>(
    work: Promise<T>,
    signal: AbortSignal,
  ): Promise<T> {
    // A rejection after it was abandoned is no one's to handle.
    work.catch(() => undefined);
    const stopped = new Promise<never>((_, reject) => {
      const giveUp = () => {
        setTimeout(
          () => reject(signal.reason as Error),
          this.options.stopGraceMs,
        ).unref();
      };
      if (signal.aborted) {
        giveUp();
      } else {
        signal.addEventListener('abort', giveUp, { once: true });
      }
    });
    stopped.catch(() => undefined);
    let result: T;
    try {
      result = await Promise.race([work, stopped]);
    } catch (error) {
      throw signal.aborted ? (signal.reason as Error) : error;
    }
    if (signal.aborted) {
      // Whatever it returned, the execution was stopped.
      throw signal.reason as Error;
    }
    return result;
  }
}

function descriptionOf(
  criteria: ApiTypes.AcceptanceCriterion[],
  key: string,
): string {
  return (
    criteria.find((criterion) => criterion.key === key)?.description ?? key
  );
}
