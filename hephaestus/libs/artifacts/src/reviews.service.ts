import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  DomainError,
  Transactional,
  type ApiTypes,
  type Env,
  assertIfMatch,
} from '@hephaestus/core';
import { TasksService } from '@hephaestus/tasks';
import { ProjectsService } from '@hephaestus/tenancy';

import { ArtifactEntity } from './artifact.entity.js';
import {
  ArtifactNotDraftError,
  TaskPlanUnusableError,
  TaskReviewRoundsExhaustedError,
} from './artifact.errors.js';
import { ArtifactsService } from './artifacts.service.js';
import { TaskPlansService } from './task-plans.service.js';
import type { ArtifactResponse } from './dto/artifact.response.js';

type Decision = ApiTypes.ArtifactReview['decision'];

const STATUS: Record<Decision, 'final' | 'rejected' | 'changes_requested'> = {
  approved: 'final',
  rejected: 'rejected',
  changes_requested: 'changes_requested',
};

/**
 * Reviews of drafts (docs/tasks.md, Request changes), by people with
 * `task:approve`. Each draft is decided on its own; the task moves on once
 * it can:
 *
 * - a rejected draft fails the task (`rejected`; its other drafts become
 *   `partial`);
 * - otherwise it waits while drafts are undecided; then, if any was sent
 *   back, the agent runs again with the comments (`revise`), else it
 *   succeeds with every final artifact and its last round's primary one.
 *
 * Deciding on the primary draft also decides on the agent's own texts beside
 * it (its answer, a summary), unless a policy asked for their approval:
 * they say the same about the same result.
 *
 * Approving makes a draft `final` at once: delivered, like any final
 * artifact, whatever happens to the task afterwards.
 */
@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(ArtifactEntity)
    private readonly artifacts: Repository<ArtifactEntity>,
    private readonly artifactsService: ArtifactsService,
    private readonly tasks: TasksService,
    private readonly projects: ProjectsService,
    private readonly access: AccessControl,
    private readonly config: ConfigService<Env, true>,
    private readonly plans: TaskPlansService,
  ) {}

  @Transactional()
  async decide(
    organizationId: string,
    projectId: string,
    taskId: string,
    artifactId: string,
    decision: Decision,
    comments: ApiTypes.ReviewComment[],
  ): Promise<ArtifactResponse> {
    await this.projects.assertAcceptsWrites(organizationId, projectId);
    const task = await this.tasks.findById(organizationId, projectId, taskId);
    const artifact = await this.artifacts.findOne({
      where: { id: artifactId, taskId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!artifact) {
      throw new NotFoundException(`Artifact ${artifactId} not found`);
    }
    assertIfMatch(artifact.version, `Artifact ${artifactId}`);
    if (artifact.status !== 'draft') {
      throw new ArtifactNotDraftError(artifact.id, artifact.status);
    }
    const maxRounds = this.config.get('REVIEW_MAX_ROUNDS', { infer: true });
    if (decision === 'changes_requested' && task.reviewRound >= maxRounds) {
      throw new TaskReviewRoundsExhaustedError(task.id, maxRounds);
    }

    artifact.review = {
      decision,
      comments,
      decidedBy: this.access.principal().sub,
      decidedAt: new Date().toISOString(),
    };
    await this.artifactsService.setStatus(artifact, STATUS[decision]);
    if (artifact.primary && decision !== 'rejected') {
      await this.settleTexts(artifact);
    }

    if (decision === 'rejected') {
      await this.tasks.transition(organizationId, taskId, 'fail', 'rejected', {
        reason: 'draft-rejected',
      });
    } else {
      await this.moveOn(organizationId, taskId, artifact.executionId!);
    }
    return this.artifactsService.findById(
      organizationId,
      projectId,
      taskId,
      artifactId,
    );
  }

  /** The round's other text drafts take the primary one's decision, without its comments. */
  private async settleTexts(primary: ArtifactEntity): Promise<void> {
    const review = primary.review!;
    const texts = await this.artifacts.find({
      where: {
        taskId: primary.taskId,
        executionId: primary.executionId!,
        kind: 'text',
        primary: false,
        status: 'draft',
      },
      order: { createdAt: 'ASC', id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    for (const text of texts) {
      if (text.approvalRequiredBy.some(({ source }) => source === 'policy')) {
        continue;
      }
      text.review = { ...review, comments: [] };
      await this.artifactsService.setStatus(text, STATUS[review.decision]);
    }
  }

  /** After a decision that didn't end the task: wait, revise or succeed. */
  private async moveOn(
    organizationId: string,
    taskId: string,
    executionId: string,
  ): Promise<void> {
    const undecided = await this.artifacts.count({
      where: { taskId, status: 'draft' },
    });
    if (undecided > 0) {
      return;
    }
    const round = await this.artifacts.find({
      where: { executionId },
      select: { id: true, status: true, primary: true, review: true },
    });
    if (round.some((artifact) => artifact.status === 'changes_requested')) {
      await this.tasks.transition(organizationId, taskId, 'revise', null, {
        reason: 'changes-requested',
      });
      return;
    }
    const primary = round.find(
      (artifact) => artifact.primary && artifact.status === 'final',
    )!;
    if (await this.materializedPlan(organizationId, taskId, executionId)) {
      // An approved plan: its subtasks do the work, the task waits.
      return;
    }
    await this.tasks.transition(organizationId, taskId, 'deliver', null, {
      reason: 'approved',
    });
    if (
      (await this.artifactsService.undeliveredPullRequests(taskId)).length > 0
    ) {
      // A pull request to open: the runner delivers it, then succeeds.
      return;
    }
    await this.tasks.transition(organizationId, taskId, 'succeed', null, {
      reason: 'nothing-to-deliver',
      outcome: {
        primaryArtifactId: primary.id,
        artifactIds: await this.artifactsService.finalIds(taskId),
        approvedBy: this.approverOf(primary),
      },
    });
  }

  /** Who approved it; null when it needed no approval. */
  private approverOf({ review }: ArtifactEntity): string | null {
    return review?.decision === 'approved' ? review.decidedBy : null;
  }

  /**
   * An approved plan becomes subtasks (`TaskPlansService.materialize`); one
   * that can't any more (an agent archived since) fails the task.
   */
  private async materializedPlan(
    organizationId: string,
    taskId: string,
    executionId: string,
  ): Promise<boolean> {
    try {
      return await this.plans.materialize(organizationId, taskId, executionId);
    } catch (error) {
      if (!(
        error instanceof DomainError || error instanceof TaskPlanUnusableError
      )) {
        throw error;
      }
      await this.tasks.transition(
        organizationId,
        taskId,
        'fail',
        'agent_failed',
        { reason: 'plan-invalid' },
      );
      return true;
    }
  }
}
