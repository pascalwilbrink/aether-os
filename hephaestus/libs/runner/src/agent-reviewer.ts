import { Injectable, Logger } from '@nestjs/common';

import type { ApiTypes } from '@hephaestus/core';
import { BudgetExceededError } from '@hephaestus/models';
import type { TaskResponse } from '@hephaestus/tasks';

import {
  AgentRuntime,
  type AgentRunInput,
  type SubmittedReview,
} from './agent-runtime.js';
import { ExecutionPreparer } from './execution-preparer.js';
import type { Checkout, CollectedCommits } from './repository-checkouts.js';
import { RunnerFailure } from './runner.errors.js';
import type { Sandbox } from './sandbox-provisioner.js';

/** A review that gave no answer is tried once more. */
const ATTEMPTS = 2;

export interface ReviewInput {
  task: TaskResponse;
  /** The run that's reviewed: its brief, revisions, knowledge, activity. */
  run: AgentRunInput;
  /** The agent's last answer. */
  summary: string;
  artifacts: ApiTypes.ArtifactResponse[];
  results: ApiTypes.CriterionResult[];
  /** The repository and what the agent committed, if it works in one. */
  checkout: Checkout | null;
  collected: CollectedCommits | null;
  /** This task's earlier reviews, oldest first. */
  earlier: ApiTypes.AgentReview[];
  /** How long it may take. */
  timeoutMs: number;
  signal: AbortSignal;
}

/** What the reviewing agent said, or why it said nothing. */
export type ReviewAnswer = Pick<
  ApiTypes.AgentReview,
  'outcome' | 'summary' | 'findings' | 'reason'
>;

/**
 * The agent review (docs/agent-reviews.md): the task's reviewing agent looks
 * at a run's result after its checks passed, before a person does. It runs
 * as itself (its own pinned version, token and metering) in a sandbox of its
 * own, with the repository at the agent's commits; that sandbox goes when
 * it's done, with whatever it changed. It never fails the task: when it
 * can't answer, the result is `not_reviewed` with the reason, and a person
 * decides without it. Only the execution being stopped is thrown.
 */
@Injectable()
export class AgentReviewer {
  private readonly logger = new Logger(AgentReviewer.name);

  constructor(
    private readonly preparer: ExecutionPreparer,
    private readonly runtime: AgentRuntime,
  ) {}

  /**
   * Whether a run's result is reviewed: the task has a reviewing agent, and
   * something in it waits for a person's approval.
   */
  applies(
    task: TaskResponse,
    artifacts: ApiTypes.ArtifactResponse[],
    commits: number,
  ): boolean {
    const { agent, artifactKinds } = task.review;
    if (!agent) return false;
    const kinds = new Set<string>(
      artifacts.filter((a) => a.status === 'pending').map((a) => a.kind),
    );
    if (commits > 0) kinds.add('pull_request');
    return artifactKinds.some((kind) => kind === '*' || kinds.has(kind));
  }

  async review(input: ReviewInput): Promise<ReviewAnswer> {
    const timeout = AbortSignal.timeout(input.timeoutMs);
    const signal = AbortSignal.any([input.signal, timeout]);
    let reason = '';
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        const answer = await unlessAborted(this.ask(input, signal), signal);
        if (answer) {
          return { ...answer, reason: null };
        }
        reason = 'The reviewing agent finished without submitting a review';
      } catch (error) {
        if (input.signal.aborted) {
          throw input.signal.reason as Error;
        }
        if (timeout.aborted) {
          reason = `The review took longer than ${Math.round(input.timeoutMs / 1000)} seconds`;
          break;
        }
        this.logger.warn(`An agent review failed: ${String(error)}`);
        reason =
          error instanceof RunnerFailure || error instanceof BudgetExceededError
            ? error.message
            : 'The reviewing agent could not run';
        if (
          error instanceof BudgetExceededError ||
          (error instanceof RunnerFailure && !error.retryable)
        ) {
          break;
        }
      }
    }
    return { outcome: 'not_reviewed', summary: null, findings: [], reason };
  }

  /** One try, in a sandbox of its own; null when nothing was submitted. */
  private async ask(
    {
      task,
      run,
      summary,
      artifacts,
      results,
      checkout,
      collected,
      earlier,
    }: ReviewInput,
    signal: AbortSignal,
  ): Promise<SubmittedReview | null> {
    const { agent } = task.review;
    if (!agent?.agentVersionId) {
      throw new Error(`Task ${task.id} has no reviewing agent`);
    }
    // Prepared as the reviewing agent: its version, token and sandbox.
    const reviewer = {
      agentId: agent.agentId,
      agentVersionId: agent.agentVersionId,
    };
    const asReviewer = withFields(task, reviewer);
    const agentVersion = await this.preparer.agentVersion(asReviewer);
    if (checkout && !agentVersion.runtime.sandboxRequired) {
      throw new RunnerFailure(
        "The reviewing agent's version runs without a sandbox (runtime.sandboxRequired), so it can't look at the repository",
        'infrastructure',
        false,
      );
    }
    await this.preparer.assertBudget(asReviewer);
    const token = await this.preparer.token(asReviewer);
    let sandbox: Sandbox | null = null;
    try {
      sandbox = await this.preparer.sandbox(
        asReviewer,
        run.executionId,
        agentVersion,
        signal,
        'review',
      );
      if (checkout && sandbox) {
        await this.preparer.checkoutForReview(
          checkout,
          sandbox,
          collected?.headSha ?? checkout.baseSha,
        );
      }
      // The files the agent delivered, beside the ones the task came with.
      const files = [
        ...new Set([
          ...task.inputFiles.map((file) => file.fileId),
          ...artifacts.flatMap((a) => (a.kind === 'file' ? [a.fileId] : [])),
        ]),
      ];
      const inputFiles = sandbox
        ? await this.preparer.inputFiles(
            withFields(asReviewer, {
              inputFiles: files.map((fileId) => ({ fileId })),
            }),
            token,
            sandbox,
          )
        : [];
      let submitted: SubmittedReview | null = null;
      const result = await this.runtime.run({
        task: withFields(run.task, reviewer),
        executionId: run.executionId,
        agentVersion,
        sandbox,
        token,
        activity: run.activity,
        artifacts: {
          submit: () =>
            Promise.reject(new Error("A reviewing agent doesn't deliver")),
        },
        revisions: run.revisions,
        failedChecks: [],
        repository: run.repository,
        inputFiles,
        context: run.context,
        review: {
          summary,
          artifacts,
          results,
          baseSha: checkout?.baseSha ?? null,
          earlier,
          submit: (review) => {
            submitted = review;
          },
        },
        signal,
      });
      if (!submitted && result.outcome === 'failed') {
        throw new RunnerFailure(result.error, 'agent_failed');
      }
      return submitted;
    } finally {
      if (sandbox) {
        await this.preparer
          .release({
            organizationId: task.organizationId,
            executionId: run.executionId,
            reference: sandbox.reference,
            purpose: 'review',
          })
          .catch((error: unknown) =>
            // The execution's own end destroys what's left.
            this.logger.warn(
              `Destroying a review's sandbox failed: ${String(error)}`,
            ),
          );
      }
    }
  }
}

/** `work`, or a rejection as soon as `signal` aborts. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  work.catch(() => undefined);
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason as Error);
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', stop));
  });
}

/** Tasks here are plain objects (the mapper's), whatever the DTO class says. */
function withFields(
  task: TaskResponse,
  fields: Partial<TaskResponse>,
): TaskResponse {
  return Object.assign({}, task, fields);
}
