import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, type Repository } from 'typeorm';

import {
  findPage,
  HephaestusEvents,
  mapPage,
  OnDomainEvent,
  Transactional,
  type ApiTypes,
  type DomainEvent,
  type HephaestusEventTypes,
  type Page,
  type ProxenosEvents,
} from '@hephaestus/core';
import { ApprovalPolicies } from '@hephaestus/policies';
import { matchesPath, TasksService } from '@hephaestus/tasks';

import {
  ArtifactEntity,
  type ApprovalRequirement,
  type ArtifactStatus,
  type FileContent,
  type JsonContent,
  type TextContent,
  type PullRequestContent,
  type VerificationContent,
  type TaskPlanContent,
} from './artifact.entity.js';
import {
  ArtifactRejectedError,
  InputArtifactUnavailableError,
} from './artifact.errors.js';
import { ArtifactMapper } from './artifact.mapper.js';
import type { ArtifactResponse } from './dto/artifact.response.js';
import type { ListArtifactsQuery } from './dto/list-artifacts.query.js';
import { TaskPlansService } from './task-plans.service.js';

/**
 * What decides which of a completed execution's artifacts need approval: the
 * task's own `review.artifactKinds`, and what policy is asked about the run.
 */
export interface CompletionReview {
  kinds: string[];
  run: {
    agentId: string;
    /** The agent version's pin (Themis), for the policy's metadata. */
    policySetVersionId: string | null;
    topLevelTaskId: string;
    parentTaskId: string | null;
  };
}

/** Where an artifact comes from: copied onto it. */
export interface ArtifactSource {
  organizationId: string;
  projectId: string;
  taskId: string;
  executionId: string;
  agentVersionId: string;
}

interface NewArtifactBase {
  title: string;
  /** The task's outcome; the last one marked primary wins. */
  primary?: boolean;
  /** For a revision: the artifact a reviewer sent back that it replaces. */
  revisionOf?: string;
  /** The task's deliverable it is (its kind must match, a file its `path`). */
  deliverableKey?: string;
  metadata?: Record<string, string>;
}

/** What an agent records (the kinds it can produce so far). */
export type NewArtifact = NewArtifactBase &
  (
    | { kind: 'text'; format: 'markdown' | 'plain'; content: string }
    | { kind: 'json'; schema?: string | null; content: unknown }
    // Uploaded to Loculus by Hephaestus from the agent's sandbox first.
    | ({ kind: 'file' } & FileContent)
    // Checked first (`TaskPlans.check`): becomes subtasks once final.
    | ({ kind: 'task_plan' } & TaskPlanContent)
  );

/** A round of checks, recorded by Hephaestus (never by the agent). */
export interface NewVerification {
  kind: 'verification';
  title: string;
  primary?: false;
  metadata?: Record<string, string>;
  round: number;
  results: ApiTypes.CriterionResult[];
}

/** Pushed commits, recorded by Hephaestus (never by the agent; docs/git.md). */
export interface NewPullRequest {
  kind: 'pull_request';
  title: string;
  primary?: boolean;
  revisionOf?: string;
  deliverableKey?: string;
  metadata?: Record<string, string>;
  linkId: string;
  repository: string;
  branch: string;
  baseBranch: string;
  headSha: string;
  description: string;
}

/** Marks the text artifact made from the agent's final answer. */
const FINAL_ANSWER = 'aether-os.final-answer';

/** What a completed execution produced (one review round). */
export interface ArtifactOutcome {
  primaryArtifactId: string;
  /** Final at once: they need no approval. */
  artifactIds: string[];
  /** Waiting for approval; none means the task can succeed. */
  draftArtifactIds: string[];
}

/** Content is stored inline up to this size (UTF-8 bytes); Loculus later. */
export const MAX_CONTENT_BYTES = 256 * 1024;
/** Artifacts one execution may record. */
export const MAX_ARTIFACTS_PER_EXECUTION = 50;

/** `ArtifactsService.outcomeFacts`. */
export interface ArtifactOutcomeFacts {
  verification: {
    rounds: number;
    firstRoundPassed: boolean | null;
    checked: boolean;
  };
  decisions: {
    approvals: number;
    rejections: number;
    changesRequested: number;
  };
  pullRequest: { state: 'open' | 'merged' | 'closed'; changedAt: Date } | null;
}

/**
 * Artifacts (docs/tasks.md, Artifacts): what tasks produce. An agent
 * records them while its execution runs (`pending`); when the execution
 * ends they become `final` (the task succeeded, with exactly one primary
 * artifact) or `partial` (it failed). Content never changes; status changes
 * emit `artifact.status-changed`.
 */
@Injectable()
export class ArtifactsService {
  constructor(
    @InjectRepository(ArtifactEntity)
    private readonly artifacts: Repository<ArtifactEntity>,
    private readonly mapper: ArtifactMapper,
    private readonly tasks: TasksService,
    private readonly events: HephaestusEvents,
    private readonly approvals: ApprovalPolicies,
    private readonly plans: TaskPlansService,
  ) {}

  /**
   * What a finished task's artifacts say about its outcome, for the
   * outcomes' backfill (docs/outcomes.md): its verification rounds (the
   * earliest one's result), people's decisions on its drafts, and its
   * latest opened pull request's state.
   */
  async outcomeFacts(taskId: string): Promise<ArtifactOutcomeFacts> {
    const artifacts = await this.artifacts.find({
      where: { taskId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const facts: ArtifactOutcomeFacts = {
      verification: { rounds: 0, firstRoundPassed: null, checked: false },
      decisions: { approvals: 0, rejections: 0, changesRequested: 0 },
      pullRequest: null,
    };
    for (const artifact of artifacts) {
      if (artifact.kind === 'verification') {
        const { results } = artifact.body as VerificationContent;
        facts.verification.rounds += 1;
        if (results.length > 0) facts.verification.checked = true;
        facts.verification.firstRoundPassed ??= results.every(
          (result) => result.outcome !== 'failed',
        );
      }
      const decision = artifact.review?.decision;
      if (decision === 'approved') facts.decisions.approvals += 1;
      else if (decision === 'rejected') facts.decisions.rejections += 1;
      else if (decision === 'changes_requested') {
        facts.decisions.changesRequested += 1;
      }
      if (artifact.kind === 'pull_request') {
        const opened = (artifact.body as PullRequestContent).pullRequest;
        if (
          opened &&
          (!facts.pullRequest ||
            artifact.updatedAt >= facts.pullRequest.changedAt)
        ) {
          facts.pullRequest = {
            state: opened.state,
            changedAt: artifact.updatedAt,
          };
        }
      }
    }
    return facts;
  }

  /**
   * Records an artifact for a running execution (the caller checks that it
   * runs). Throws `ArtifactRejectedError` past the limits.
   */
  @Transactional()
  async record(
    source: ArtifactSource,
    input: NewArtifact | NewPullRequest,
  ): Promise<ArtifactResponse> {
    // A file's bytes are in Loculus; only what's inline counts here.
    const size =
      input.kind === 'text'
        ? Buffer.byteLength(input.content)
        : input.kind === 'pull_request'
          ? Buffer.byteLength(input.description)
          : input.kind === 'file'
            ? 0
            : input.kind === 'task_plan'
              ? Buffer.byteLength(JSON.stringify(input))
              : Buffer.byteLength(JSON.stringify(input.content ?? null));
    if (size > MAX_CONTENT_BYTES) {
      throw new ArtifactRejectedError(
        `The content is ${size} bytes; at most ${MAX_CONTENT_BYTES} are allowed`,
      );
    }
    if (input.kind === 'task_plan') {
      const problems = await this.plans.check(
        source.organizationId,
        source.taskId,
        input,
      );
      if (problems.length > 0) {
        throw new ArtifactRejectedError(
          `The plan can't become subtasks:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
        );
      }
      // A plan is the task's outcome: its subtasks do the work.
      input = { ...input, primary: true };
    }
    if (input.revisionOf) {
      const revised = await this.artifacts.findOneBy({
        id: input.revisionOf,
        taskId: source.taskId,
        status: 'changes_requested',
      });
      if (!revised) {
        throw new ArtifactRejectedError(
          'revises must name an artifact of this task a reviewer sent back',
        );
      }
    }
    if (input.deliverableKey) {
      const task = await this.tasks.findById(
        source.organizationId,
        source.projectId,
        source.taskId,
      );
      const deliverable = task.deliverables.find(
        (candidate) => candidate.key === input.deliverableKey,
      );
      if (!deliverable) {
        throw new ArtifactRejectedError(
          `The task has no deliverable ${input.deliverableKey}${task.deliverables.length ? ` (it has ${task.deliverables.map((d) => d.key).join(', ')})` : ''}`,
        );
      }
      if (deliverable.kind !== input.kind) {
        throw new ArtifactRejectedError(
          `The deliverable ${deliverable.key} is a ${deliverable.kind}, not a ${input.kind}`,
        );
      }
      if (
        input.kind === 'file' &&
        deliverable.path &&
        !matchesPath(input.fileName, deliverable.path)
      ) {
        throw new ArtifactRejectedError(
          `The deliverable ${deliverable.key} is a file named ${deliverable.path}, not ${input.fileName}`,
        );
      }
      // The primary deliverable is the task's outcome.
      if (deliverable.primary) {
        input = { ...input, primary: true };
      }
    }
    const recorded = await this.artifacts.count({
      where: { executionId: source.executionId },
    });
    if (recorded >= MAX_ARTIFACTS_PER_EXECUTION) {
      throw new ArtifactRejectedError(
        `At most ${MAX_ARTIFACTS_PER_EXECUTION} artifacts per execution`,
      );
    }

    if (input.primary) {
      // Pending artifacts aren't anything yet: only one can be the outcome.
      await this.artifacts.update(
        { executionId: source.executionId, status: 'pending', primary: true },
        { primary: false },
      );
    }
    const entity = this.mapper.toEntity(source, input, new Date());
    await this.artifacts.insert(
      entity as Parameters<Repository<ArtifactEntity>['insert']>[0],
    );
    await this.events.emit({
      eventType: 'artifact.created',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: {
        artifactId: entity.id,
        taskId: entity.taskId,
        executionId: entity.executionId!,
        kind: entity.kind,
        status: entity.status,
        primary: entity.primary,
      },
    });
    return this.mapper.toResponse(entity);
  }

  /** Whether an artifact is a `task_plan` (an execution's outcome). */
  async isPlan(artifactId: string): Promise<boolean> {
    return (
      (
        await this.artifacts.findOne({
          where: { id: artifactId },
          select: { id: true, kind: true },
        })
      )?.kind === 'task_plan'
    );
  }

  /**
   * When the execution's final outcome is a `task_plan`: makes its entries
   * subtasks and the task `waiting` (`TaskPlansService.materialize`), true.
   */
  materializePlan(
    organizationId: string,
    taskId: string,
    executionId: string,
  ): Promise<boolean> {
    return this.plans.materialize(organizationId, taskId, executionId);
  }

  /**
   * Makes sure the execution has its outcome: one primary artifact. The one
   * the agent marked; else its final answer, as a text artifact (`Answer`;
   * a later answer replaces an earlier one, which becomes `partial`; in a
   * revision run it revises the `Answer` a reviewer sent back); else
   * its latest artifact. False when there is nothing at all. Verification
   * artifacts are never the outcome.
   */
  @Transactional()
  async settle(source: ArtifactSource, finalAnswer: string): Promise<boolean> {
    const outcomes = (await this.pendingOf(source.executionId)).filter(
      (artifact) => artifact.kind !== 'verification',
    );
    const primary = outcomes.find((artifact) => artifact.primary);
    const isAnswer = primary?.metadata[FINAL_ANSWER] === 'true';
    if (primary && !isAnswer) {
      return true;
    }
    if (finalAnswer.trim()) {
      if (primary) {
        if ((primary.body as { content?: unknown }).content === finalAnswer) {
          return true;
        }
        primary.primary = false;
        await this.setStatus(primary, 'partial');
      }
      // A revision run's answer revises the answer a reviewer sent back.
      const sentBack = (await this.revisionRequests(source.taskId)).find(
        (artifact) => artifact.metadata[FINAL_ANSWER] === 'true',
      );
      await this.record(source, {
        kind: 'text',
        format: 'markdown',
        title: 'Answer',
        content: finalAnswer,
        primary: true,
        metadata: { [FINAL_ANSWER]: 'true' },
        revisionOf: sentBack?.id,
      });
      return true;
    }
    if (primary) {
      return true;
    }
    const latest = outcomes.at(-1);
    if (!latest) {
      return false;
    }
    latest.primary = true;
    await this.artifacts.save(latest);
    return true;
  }

  /**
   * The execution completed: its pending artifacts become `draft` if they
   * need approval, else `final` (docs/tasks.md, What needs approval). One
   * needs approval when the task's `review.artifactKinds` names its kind
   * (`*` for all), or when policy requires it (`ApprovalPolicies`, Themis's
   * `approval` point, asked for each; it can only add, and requires approval
   * when it can't be evaluated). Never verification artifacts. Why is kept
   * on each (`approvalRequiredBy`). Settles the outcome first (`settle`);
   * null when there is none.
   */
  @Transactional()
  async complete(
    source: ArtifactSource,
    finalAnswer: string,
    review: CompletionReview,
  ): Promise<ArtifactOutcome | null> {
    if (!(await this.settle(source, finalAnswer))) {
      return null;
    }
    const pending = await this.pendingOf(source.executionId);
    const requirements = await Promise.all(
      pending.map((artifact) =>
        artifact.kind === 'verification'
          ? Promise.resolve([])
          : this.approvalRequirements(source, artifact, review),
      ),
    );
    for (const [index, artifact] of pending.entries()) {
      artifact.approvalRequiredBy = requirements[index];
      await this.setStatus(
        artifact,
        requirements[index].length > 0 ? 'draft' : 'final',
      );
    }
    return {
      primaryArtifactId: pending.find((artifact) => artifact.primary)!.id,
      artifactIds: pending
        .filter((artifact) => artifact.status === 'final')
        .map((artifact) => artifact.id),
      draftArtifactIds: pending
        .filter((artifact) => artifact.status === 'draft')
        .map((artifact) => artifact.id),
    };
  }

  /** Why an artifact needs approval: the task's setting, policy, both, none. */
  private async approvalRequirements(
    source: ArtifactSource,
    artifact: ArtifactEntity,
    review: CompletionReview,
  ): Promise<ApprovalRequirement[]> {
    const requirements: ApprovalRequirement[] = [];
    if (review.kinds.includes('*') || review.kinds.includes(artifact.kind)) {
      requirements.push({ source: 'task', policyId: null, reason: null });
    }
    const body = artifact.body as Partial<PullRequestContent>;
    const decision = await this.approvals.decide({
      artifact: {
        id: artifact.id,
        kind: artifact.kind,
        title: artifact.title,
        primary: artifact.primary,
        deliverableKey: artifact.deliverableKey,
        ...(artifact.kind === 'pull_request'
          ? {
              pullRequest: {
                repository: body.repository!,
                branch: body.branch!,
                baseBranch: body.baseBranch!,
              },
            }
          : {}),
      },
      task: {
        id: source.taskId,
        topLevelTaskId: review.run.topLevelTaskId,
        parentTaskId: review.run.parentTaskId,
        reviewKinds: review.kinds,
      },
      run: {
        organizationId: source.organizationId,
        projectId: source.projectId,
        agentId: review.run.agentId,
        agentVersionId: source.agentVersionId,
        policySetVersionId: review.run.policySetVersionId,
        executionId: source.executionId,
      },
    });
    if (decision.required) {
      requirements.push({
        source: 'policy',
        policyId: decision.policyId,
        reason: decision.reason,
      });
    }
    return requirements;
  }

  /** Records a round of checks (`pending`, like the run's other artifacts). */
  @Transactional()
  async recordVerification(
    source: ArtifactSource,
    round: number,
    results: ApiTypes.CriterionResult[],
  ): Promise<string> {
    const entity = this.mapper.toEntity(
      source,
      {
        kind: 'verification',
        title: `Verification, round ${round}`,
        round,
        results,
      },
      new Date(),
    );
    await this.artifacts.insert(
      entity as Parameters<Repository<ArtifactEntity>['insert']>[0],
    );
    await this.events.emit({
      eventType: 'artifact.created',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: {
        artifactId: entity.id,
        taskId: entity.taskId,
        executionId: entity.executionId!,
        kind: entity.kind,
        status: entity.status,
        primary: false,
      },
    });
    return entity.id;
  }

  /**
   * What checks look at: the execution's pending artifacts and the task's
   * final ones (e.g. approved in an earlier review round), without
   * verification artifacts.
   */
  async forVerification(
    taskId: string,
    executionId: string,
  ): Promise<ArtifactResponse[]> {
    const found = await this.artifacts.find({
      where: [
        { executionId, status: 'pending', kind: Not('verification') },
        { taskId, status: 'final', kind: Not('verification') },
      ],
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return found.map((artifact) => this.mapper.toResponse(artifact));
  }

  /** Every final artifact of the task, oldest first (its outcome's list). */
  /**
   * The task's final `pull_request` artifacts that delivery hasn't opened
   * yet (docs/git.md: delivery opens the pull request).
   */
  async undeliveredPullRequests(taskId: string): Promise<ArtifactResponse[]> {
    const entities = await this.artifacts
      .createQueryBuilder('artifact')
      .where('artifact.task_id = :taskId', { taskId })
      .andWhere(`artifact.kind = 'pull_request'`)
      .andWhere(`artifact.status = 'final'`)
      .andWhere(`artifact.body -> 'pullRequest' = 'null'::jsonb`)
      .orderBy('artifact.created_at', 'ASC')
      .getMany();
    return entities.map((entity) => this.mapper.toResponse(entity));
  }

  /** Delivery opened (or adopted) the pull request. */
  async markDelivered(
    artifactId: string,
    pullRequest: NonNullable<PullRequestContent['pullRequest']>,
  ): Promise<void> {
    await this.artifacts.query(
      `UPDATE artifacts
          SET body = jsonb_set(body, '{pullRequest}', $2::jsonb),
              updated_at = now(),
              version = version + 1
        WHERE id = $1`,
      [artifactId, JSON.stringify(pullRequest)],
    );
  }

  /** What a delivered task succeeds with: its latest final primary artifact, and all its final ones. */
  async outcome(taskId: string): Promise<{
    primaryArtifactId: string;
    artifactIds: string[];
    approvedBy: string | null;
  }> {
    const primary = await this.artifacts.findOneOrFail({
      where: { taskId, status: 'final', primary: true },
      order: { createdAt: 'DESC', id: 'DESC' },
      select: { id: true, review: true },
    });
    return {
      primaryArtifactId: primary.id,
      artifactIds: await this.finalIds(taskId),
      approvedBy:
        primary.review?.decision === 'approved'
          ? primary.review.decidedBy
          : null,
    };
  }

  /**
   * GitHub changed a pull request (Proxenos, `git.pull-request.updated`):
   * the `pull_request` artifacts it belongs to follow its state, and a
   * merged or closed one's branch goes (docs/git.md, Branch cleanup).
   */
  @OnDomainEvent('proxenos.git.pull-request.updated')
  @Transactional()
  async onPullRequestUpdated(
    event: DomainEvent<ProxenosEvents.GitPullRequestUpdated>,
  ): Promise<void> {
    const { repository, branch, number, state, url } = event.payload;
    const organizationId = event.organizationId;
    if (!organizationId) {
      return;
    }
    // Each artifact's state before, so only a change is told
    // (`artifact.delivery-changed`, docs/outcomes.md).
    const [changed] = (await this.artifacts.query(
      `WITH matched AS (
         SELECT id, body -> 'pullRequest' ->> 'state' AS previous
           FROM artifacts
          WHERE organization_id = $1
            AND kind = 'pull_request'
            AND body ->> 'repository' = $2
            AND body ->> 'branch' = $3
            AND (body -> 'pullRequest' ->> 'number')::int = $4
          FOR UPDATE
       )
       UPDATE artifacts
          SET body = jsonb_set(body, '{pullRequest}', $5::jsonb),
              updated_at = now(),
              version = version + 1
         FROM matched
        WHERE artifacts.id = matched.id
       RETURNING artifacts.id, artifacts.task_id, artifacts.project_id,
                 artifacts.version, matched.previous`,
      [
        organizationId,
        repository,
        branch,
        number,
        JSON.stringify({ number, url, state }),
      ],
    )) as [
      {
        id: string;
        task_id: string;
        project_id: string;
        version: number;
        previous: string | null;
      }[],
      number,
    ];
    for (const row of changed) {
      if (row.previous === state) {
        continue;
      }
      await this.events.emit({
        eventType: 'artifact.delivery-changed',
        aggregateId: row.id,
        aggregateVersion: row.version,
        organizationId,
        projectId: row.project_id,
        payload: {
          artifactId: row.id,
          taskId: row.task_id,
          kind: 'pull_request',
          state,
        },
      });
    }
    const topLevelTaskId = /^aether\/([0-9a-f-]{36})$/.exec(branch)?.[1];
    if (topLevelTaskId && state !== 'open') {
      await this.tasks.requestBranchCleanup(organizationId, topLevelTaskId);
    }
  }

  /**
   * The artifacts a task starts from (docs/tasks.md, Inputs from
   * dependencies), in the order given: a dependency's primary artifact (or
   * its final one for a deliverable, the latest), or a final artifact of
   * the project by ID. For the runner: no caller. Anything it can't use is
   * `InputArtifactUnavailableError`.
   */
  async inputsFor(task: {
    organizationId: string;
    projectId: string;
    inputArtifacts: readonly ApiTypes.TaskInputArtifact[];
  }): Promise<InputArtifact[]> {
    const resolved: InputArtifact[] = [];
    for (const input of task.inputArtifacts) {
      const entity =
        'artifactId' in input
          ? await this.artifacts.findOneBy({
              id: input.artifactId,
              organizationId: task.organizationId,
            })
          : await this.dependencyArtifact(task.organizationId, input);
      const name =
        'artifactId' in input
          ? `The input artifact ${input.artifactId}`
          : `The input artifact of task ${input.taskId}`;
      if (!entity || entity.projectId !== task.projectId) {
        throw new InputArtifactUnavailableError(
          `${name} isn't an artifact of the task's project`,
        );
      }
      if (entity.status !== 'final') {
        throw new InputArtifactUnavailableError(
          `${name} is ${entity.status}, not final`,
        );
      }
      if (entity.kind === 'verification') {
        throw new InputArtifactUnavailableError(
          `${name} is a verification round, which a task can't start from`,
        );
      }
      resolved.push(inputArtifactOf(entity));
    }
    return resolved;
  }

  private async dependencyArtifact(
    organizationId: string,
    input: ApiTypes.TaskInputArtifactFromTask,
  ): Promise<ArtifactEntity | null> {
    const dependency = await this.tasks.get(input.taskId).catch(() => null);
    if (!dependency || dependency.organizationId !== organizationId) {
      throw new InputArtifactUnavailableError(
        `The task ${input.taskId} an input artifact comes from doesn't exist`,
      );
    }
    if (dependency.status !== 'succeeded') {
      throw new InputArtifactUnavailableError(
        `The task ${input.taskId} an input artifact comes from is ${dependency.status}, not succeeded`,
      );
    }
    if (input.deliverableKey) {
      const found = await this.artifacts.findOne({
        where: {
          taskId: input.taskId,
          deliverableKey: input.deliverableKey,
          status: 'final',
        },
        order: { createdAt: 'DESC', id: 'DESC' },
      });
      if (!found) {
        throw new InputArtifactUnavailableError(
          `The task ${input.taskId} has no final artifact for its deliverable ${input.deliverableKey}`,
        );
      }
      return found;
    }
    if (!dependency.primaryArtifactId) {
      throw new InputArtifactUnavailableError(
        `The task ${input.taskId} has no primary artifact`,
      );
    }
    return this.artifacts.findOneBy({ id: dependency.primaryArtifactId });
  }

  async finalIds(taskId: string): Promise<string[]> {
    return (
      await this.artifacts.find({
        where: { taskId, status: 'final' },
        order: { createdAt: 'ASC', id: 'ASC' },
        select: { id: true },
      })
    ).map((artifact) => artifact.id);
  }

  /**
   * What reviewers sent back and the agent hasn't revised yet: the input of
   * a revision run, with the reviewers' comments (`review`). One sent back
   * along with the main result has none of its own: nothing to revise.
   */
  async revisionRequests(taskId: string): Promise<ArtifactResponse[]> {
    const sentBack = await this.artifacts.find({
      where: { taskId, status: 'changes_requested' },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    if (sentBack.length === 0) {
      return [];
    }
    const revised = new Set(
      (
        await this.artifacts.find({
          where: {
            taskId,
            revisionOf: In(sentBack.map((artifact) => artifact.id)),
            status: Not('partial'),
          },
          select: { id: true, revisionOf: true },
        })
      ).map((artifact) => artifact.revisionOf),
    );
    return sentBack
      .filter(
        (artifact) =>
          !revised.has(artifact.id) &&
          (artifact.review?.comments.length ?? 0) > 0,
      )
      .map((artifact) => this.mapper.toResponse(artifact));
  }

  /**
   * A task that failed or was cancelled leaves nothing waiting: its drafts
   * and pending artifacts become `partial` (docs/tasks.md, Status). Final
   * ones stay final: delivery isn't undone.
   */
  @OnDomainEvent('hephaestus.task.failed')
  @OnDomainEvent('hephaestus.task.cancelled')
  async onTaskEnded(
    event: DomainEvent<
      HephaestusEventTypes.TaskFailed | HephaestusEventTypes.TaskCancelled
    >,
  ): Promise<void> {
    const left = await this.artifacts.find({
      where: {
        taskId: event.payload.taskId,
        status: In(['draft', 'pending']),
      },
      order: { createdAt: 'ASC', id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    for (const artifact of left) {
      artifact.primary = false;
      await this.setStatus(artifact, 'partial');
    }
  }

  /**
   * The execution failed or stopped: its pending artifacts are `partial`,
   * kept for inspection, never primary.
   */
  @Transactional()
  async abandon(executionId: string): Promise<void> {
    for (const artifact of await this.pendingOf(executionId)) {
      artifact.primary = false;
      await this.setStatus(artifact, 'partial');
    }
  }

  /**
   * What a failed task left (`partial` artifacts, newest first, at most
   * five), each as a line or two for its planner's prompt (docs/tasks.md,
   * Subtask failure): text and JSON shortened, a file by its name, a pull
   * request by its branch.
   */
  async partialsOf(taskId: string): Promise<PartialArtifact[]> {
    const entities = await this.artifacts.find({
      where: { taskId, status: 'partial' },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 5,
    });
    return entities.map((entity) => ({
      kind: entity.kind,
      title: entity.title,
      excerpt: excerptOf(entity),
    }));
  }

  async list(
    organizationId: string,
    projectId: string,
    taskId: string,
    query: ListArtifactsQuery,
  ): Promise<Page<ArtifactResponse>> {
    // 404 for another organization's or project's task.
    await this.tasks.findById(organizationId, projectId, taskId);
    const { status, ...page } = query;
    const entities = await findPage(
      this.artifacts,
      {
        where: { taskId, ...(status ? { status } : {}) },
        sortBy: 'createdAt',
        direction: 'ASC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    projectId: string,
    taskId: string,
    artifactId: string,
  ): Promise<ArtifactResponse> {
    await this.tasks.findById(organizationId, projectId, taskId);
    const entity = await this.artifacts.findOneBy({ id: artifactId, taskId });
    if (!entity) {
      throw new NotFoundException(`Artifact ${artifactId} not found`);
    }
    return this.mapper.toResponse(entity);
  }

  private pendingOf(executionId: string): Promise<ArtifactEntity[]> {
    return this.artifacts.find({
      where: { executionId, status: 'pending' },
      order: { createdAt: 'ASC', id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /**
   * Changes an artifact's status (and saves what else changed on it), with
   * its `artifact.status-changed` event. Within this library only.
   */
  async setStatus(artifact: ArtifactEntity, to: ArtifactStatus): Promise<void> {
    const from = artifact.status;
    artifact.status = to;
    artifact.updatedAt = new Date();
    artifact.version += 1;
    await this.artifacts.save(artifact);
    await this.events.emit({
      eventType: 'artifact.status-changed',
      aggregateId: artifact.id,
      aggregateVersion: artifact.version,
      organizationId: artifact.organizationId,
      projectId: artifact.projectId,
      payload: {
        artifactId: artifact.id,
        taskId: artifact.taskId,
        from,
        to,
        revisionOf: artifact.revisionOf,
      },
    });
  }
}

/** A failed task's partial artifact, for its planner (`partialsOf`). */
export interface PartialArtifact {
  kind: string;
  title: string;
  /** Its content shortened (at most 2,000 characters), or what it names. */
  excerpt: string | null;
}

const EXCERPT_CHARACTERS = 2000;

function excerptOf(entity: ArtifactEntity): string | null {
  const body = entity.body as unknown as Record<string, unknown>;
  const cut = (text: string) =>
    text.length > EXCERPT_CHARACTERS
      ? `${text.slice(0, EXCERPT_CHARACTERS)}…`
      : text;
  switch (entity.kind) {
    case 'text':
      return typeof body.content === 'string' ? cut(body.content) : null;
    case 'json':
      return cut(JSON.stringify(body.content ?? null));
    case 'file':
      return typeof body.fileName === 'string' ? `File ${body.fileName}` : null;
    case 'pull_request':
      return typeof body.branch === 'string' ? `Branch ${body.branch}` : null;
    default:
      return null;
  }
}

/** At most this much of an input artifact's text goes into a prompt. */
export const MAX_INPUT_ARTIFACT_CHARS = 64 * 1024;

/**
 * An artifact a task starts from, as the runner needs it: text for the
 * prompt (a `text` artifact's content, a `json` or `task_plan` one's as
 * JSON), a file to copy into the sandbox, or a pull request to name.
 */
export interface InputArtifact {
  artifactId: string;
  taskId: string;
  kind: 'text' | 'json' | 'pull_request' | 'file' | 'task_plan';
  title: string;
  deliverableKey: string | null;
  /** At most `MAX_INPUT_ARTIFACT_CHARS`; null for a file or pull request. */
  text: string | null;
  truncated: boolean;
  file: FileContent | null;
  pullRequest: {
    repository: string;
    branch: string;
    url: string | null;
  } | null;
}

function inputArtifactOf(entity: ArtifactEntity): InputArtifact {
  const kind = entity.kind as InputArtifact['kind'];
  let full: string | null = null;
  if (kind === 'text') full = (entity.body as TextContent).content;
  else if (kind === 'json') {
    full = JSON.stringify((entity.body as JsonContent).content, null, 2);
  } else if (kind === 'task_plan') full = JSON.stringify(entity.body, null, 2);
  const pullRequest =
    kind === 'pull_request' ? (entity.body as PullRequestContent) : null;
  return {
    artifactId: entity.id,
    taskId: entity.taskId,
    kind,
    title: entity.title,
    deliverableKey: entity.deliverableKey,
    text: full === null ? null : full.slice(0, MAX_INPUT_ARTIFACT_CHARS),
    truncated: full !== null && full.length > MAX_INPUT_ARTIFACT_CHARS,
    file: kind === 'file' ? (entity.body as FileContent) : null,
    pullRequest: pullRequest && {
      repository: pullRequest.repository,
      branch: pullRequest.branch,
      url: pullRequest.pullRequest?.url ?? null,
    },
  };
}
