import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  OnDomainEvent,
  Transactional,
  type DomainEvent,
  type HephaestusEvents,
} from '@kriterion/core';
import { JudgementsService } from '@kriterion/judgements';

import { deliveryOf, originOf, reviewOf } from './origin.js';
import { TaskOutcomeEntity } from './task-outcome.entity.js';

/** Hephaestus's events an outcome is folded from (docs/outcomes.md). */
export const OUTCOME_SUBSCRIPTIONS = [
  'task.created',
  'task.verified',
  'task.succeeded',
  'task.failed',
  'task.cancelled',
  'task.agent-reviewed',
  'task.outcome-recorded',
  'task.outcome-announced',
  'task.feedback-recorded',
  'task.feedback-withdrawn',
  'artifact.status-changed',
  'artifact.delivery-changed',
];

type Final = 'succeeded' | 'failed' | 'cancelled';

/**
 * Folds Hephaestus's events into one outcome per task (through the inbox:
 * each event once, in the handler's transaction). They may come in any
 * order: the first makes the row, counters add up whatever the order, and
 * what changes over a task's life (its final status, the pull request's
 * state, what it used) is kept from the latest event by `occurredAt`.
 * Every change bumps the row's version. An outcome Hephaestus announced
 * whole (the backfill) replaces what was folded, and the counted events
 * from before it are left out from then on, since it holds them.
 */
@Injectable()
export class OutcomeFolder {
  constructor(
    @InjectRepository(TaskOutcomeEntity)
    private readonly outcomes: Repository<TaskOutcomeEntity>,
    private readonly judgements: JudgementsService,
  ) {}

  @OnDomainEvent('hephaestus.task.created')
  @Transactional()
  async onCreated(
    event: DomainEvent<HephaestusEvents.TaskCreated>,
  ): Promise<void> {
    const created = event.payload;
    await this.fold(event, created.taskId, (outcome) => {
      outcome.topLevelTaskId = created.topLevelTaskId;
      outcome.parentTaskId = created.parentTaskId;
      outcome.agentId = created.agentId;
      outcome.agentVersionId = created.agentVersionId;
      outcome.taskTemplateId = created.taskTemplateId;
      outcome.taskTemplateVersion = created.taskTemplateVersion;
      outcome.origin = originOf(created);
      outcome.createdAt = new Date(event.occurredAt);
    });
  }

  @OnDomainEvent('hephaestus.task.verified')
  @Transactional()
  async onVerified(
    event: DomainEvent<HephaestusEvents.TaskVerified>,
  ): Promise<void> {
    const at = new Date(event.occurredAt);
    await this.fold(event, event.payload.taskId, (outcome) => {
      if (inAnnounced(outcome, at)) return false;
      outcome.verificationRounds += 1;
      if (event.payload.results.length > 0) outcome.checked = true;
      if (!outcome.firstVerifiedAt || at < outcome.firstVerifiedAt) {
        outcome.firstVerifiedAt = at;
        outcome.firstRoundPassed = event.payload.passed;
      }
    });
  }

  @OnDomainEvent('hephaestus.task.succeeded')
  @Transactional()
  async onSucceeded(
    event: DomainEvent<HephaestusEvents.TaskSucceeded>,
  ): Promise<void> {
    await this.finish(event, 'succeeded', null, null);
  }

  @OnDomainEvent('hephaestus.task.failed')
  @Transactional()
  async onFailed(
    event: DomainEvent<HephaestusEvents.TaskFailed>,
  ): Promise<void> {
    await this.finish(event, 'failed', event.payload.failureReason, null);
  }

  @OnDomainEvent('hephaestus.task.cancelled')
  @Transactional()
  async onCancelled(
    event: DomainEvent<HephaestusEvents.TaskCancelled>,
  ): Promise<void> {
    await this.finish(event, 'cancelled', null, event.payload.cancelledBy);
  }

  @OnDomainEvent('hephaestus.task.agent-reviewed')
  @Transactional()
  async onAgentReviewed(
    event: DomainEvent<HephaestusEvents.TaskAgentReviewed>,
  ): Promise<void> {
    await this.fold(event, event.payload.taskId, (outcome) => {
      if (event.payload.outcome === 'not_reviewed') return false;
      if (inAnnounced(outcome, new Date(event.occurredAt))) return false;
      outcome.agentReviewRounds += 1;
      outcome.agentReviewBlockingFindings += event.payload.blocking;
    });
  }

  @OnDomainEvent('hephaestus.task.outcome-recorded')
  @Transactional()
  async onOutcomeRecorded(
    event: DomainEvent<HephaestusEvents.TaskOutcomeRecorded>,
  ): Promise<void> {
    const at = new Date(event.occurredAt);
    const recorded = event.payload;
    await this.fold(event, recorded.taskId, (outcome) => {
      if (outcome.outcomeRecordedAt && at < outcome.outcomeRecordedAt) {
        return false;
      }
      outcome.outcomeRecordedAt = at;
      outcome.executions = recorded.executions;
      outcome.pausedSeconds = recorded.pausedSeconds;
      outcome.reviewWaitSeconds = recorded.reviewWaitSeconds;
      outcome.skills = recorded.skills.map(({ name, version }) => ({
        name,
        version,
      }));
      outcome.knowledge = recorded.knowledge.map(
        ({ source, refId, version, use }) => ({ source, refId, version, use }),
      );
    });
  }

  @OnDomainEvent('hephaestus.task.feedback-recorded')
  @Transactional()
  async onFeedbackRecorded(
    event: DomainEvent<HephaestusEvents.TaskFeedbackRecorded>,
  ): Promise<void> {
    const { rating, previousRating } = event.payload;
    await this.fold(event, event.payload.taskId, (outcome) => {
      if (inAnnounced(outcome, new Date(event.occurredAt))) return false;
      count(outcome, rating, 1);
      if (previousRating) count(outcome, previousRating, -1);
    });
  }

  @OnDomainEvent('hephaestus.task.feedback-withdrawn')
  @Transactional()
  async onFeedbackWithdrawn(
    event: DomainEvent<HephaestusEvents.TaskFeedbackWithdrawn>,
  ): Promise<void> {
    await this.fold(event, event.payload.taskId, (outcome) => {
      if (inAnnounced(outcome, new Date(event.occurredAt))) return false;
      count(outcome, event.payload.rating, -1);
    });
  }

  /** A person's decision on a draft: from `draft` to final, rejected or sent back. */
  @OnDomainEvent('hephaestus.artifact.status-changed')
  @Transactional()
  async onArtifactStatusChanged(
    event: DomainEvent<HephaestusEvents.ArtifactStatusChanged>,
  ): Promise<void> {
    const { from, to } = event.payload;
    if (from !== 'draft') return;
    await this.fold(event, event.payload.taskId, (outcome) => {
      if (inAnnounced(outcome, new Date(event.occurredAt))) return false;
      if (to === 'final') outcome.approvals += 1;
      else if (to === 'rejected') outcome.rejections += 1;
      else if (to === 'changes_requested') outcome.changesRequested += 1;
      else return false;
      outcome.review = reviewOf(outcome);
    });
  }

  @OnDomainEvent('hephaestus.artifact.delivery-changed')
  @Transactional()
  async onDeliveryChanged(
    event: DomainEvent<HephaestusEvents.ArtifactDeliveryChanged>,
  ): Promise<void> {
    const at = new Date(event.occurredAt);
    await this.fold(event, event.payload.taskId, (outcome) => {
      if (outcome.deliveryAt && at < outcome.deliveryAt) return false;
      outcome.deliveryAt = at;
      outcome.delivery = deliveryOf(event.payload.state);
    });
  }

  /**
   * A finished task's whole outcome, announced by Hephaestus (the backfill,
   * docs/outcomes.md): it replaces what was folded, unless an announcement
   * as new is in already (so announcing again changes nothing). Events
   * from after it still count; the ones from before are in it.
   */
  @OnDomainEvent('hephaestus.task.outcome-announced')
  @Transactional()
  async onAnnounced(
    event: DomainEvent<HephaestusEvents.TaskOutcomeAnnounced>,
  ): Promise<void> {
    const at = new Date(event.occurredAt);
    const announced = event.payload;
    const judgeScore = !event.organizationId
      ? null
      : await this.judgements.meanLatestScore(
          event.organizationId,
          announced.taskId,
        );
    await this.fold(event, announced.taskId, (outcome) => {
      if (outcome.announcedAt && at <= outcome.announcedAt) return false;
      outcome.announcedAt = at;
      outcome.topLevelTaskId = announced.topLevelTaskId;
      outcome.parentTaskId = announced.parentTaskId;
      outcome.agentId = announced.agentId;
      outcome.agentVersionId = announced.agentVersionId;
      outcome.taskTemplateId = announced.taskTemplateId;
      outcome.taskTemplateVersion = announced.taskTemplateVersion;
      outcome.origin = originOf(announced);
      outcome.createdAt = new Date(announced.createdAt);
      outcome.status = announced.status;
      outcome.failureReason = announced.failureReason;
      // Not kept on the task: a `task.cancelled` from before keeps its own.
      if (announced.status !== 'cancelled') outcome.cancelledBy = null;
      outcome.finishedAt = new Date(announced.finishedAt);
      outcome.judgeScore = judgeScore;
      outcome.costCheckedAt = null;
      const { verification, agentReviews, decisions, pullRequest } = announced;
      outcome.verificationRounds = verification.rounds;
      outcome.checked = verification.checked;
      outcome.firstRoundPassed = verification.firstRoundPassed;
      // When the first round ran isn't announced: no later round is earlier
      // than the task's creation, so none replaces it.
      outcome.firstVerifiedAt =
        verification.rounds > 0 ? outcome.createdAt : null;
      outcome.agentReviewRounds = agentReviews.rounds;
      outcome.agentReviewBlockingFindings = agentReviews.blocking;
      outcome.approvals = decisions.approvals;
      outcome.rejections = decisions.rejections;
      outcome.changesRequested = decisions.changesRequested;
      outcome.review = reviewOf(outcome);
      outcome.delivery = pullRequest ? deliveryOf(pullRequest.state) : 'none';
      outcome.deliveryAt = pullRequest ? new Date(pullRequest.changedAt) : null;
      outcome.feedbackGood = announced.feedback.good;
      outcome.feedbackBad = announced.feedback.bad;
      outcome.outcomeRecordedAt = at;
      outcome.executions = announced.executions;
      outcome.pausedSeconds = announced.pausedSeconds;
      outcome.reviewWaitSeconds = announced.reviewWaitSeconds;
      outcome.skills = announced.skills.map(({ name, version }) => ({
        name,
        version,
      }));
      outcome.knowledge = announced.knowledge.map(
        ({ source, refId, version, use }) => ({ source, refId, version, use }),
      );
    });
  }

  /** A final status, kept when it's the latest; the judge's mean score with it. */
  private async finish(
    event: DomainEvent<{ taskId: string }>,
    status: Final,
    failureReason: string | null,
    cancelledBy: string | null,
  ): Promise<void> {
    const at = new Date(event.occurredAt);
    const judgeScore = !event.organizationId
      ? null
      : await this.judgements.meanLatestScore(
          event.organizationId,
          event.payload.taskId,
        );
    await this.fold(event, event.payload.taskId, (outcome) => {
      if (outcome.finishedAt && at < outcome.finishedAt) return false;
      outcome.status = status;
      outcome.failureReason = failureReason;
      outcome.cancelledBy = cancelledBy;
      outcome.finishedAt = at;
      outcome.judgeScore = judgeScore;
      // A later end (a retry) may have cost more: read it again.
      outcome.costCheckedAt = null;
    });
  }

  /**
   * Applies a change to the task's outcome, made first when this is the
   * first event about it (locked, so events about one task take turns).
   * A change that returns false changed nothing. Events without an
   * organization and project (not a task's) are ignored.
   */
  private async fold(
    event: DomainEvent<unknown>,
    taskId: string,
    change: (outcome: TaskOutcomeEntity) => boolean | void,
  ): Promise<void> {
    const { organizationId, projectId } = event;
    if (!organizationId || !projectId) return;
    await this.outcomes
      .createQueryBuilder()
      .insert()
      .values({
        taskId,
        organizationId,
        projectId,
        updatedAt: new Date(),
      })
      .orIgnore()
      .execute();
    const outcome = await this.outcomes.findOne({
      where: { taskId, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!outcome) return;
    if (change(outcome) === false) return;
    outcome.version += 1;
    outcome.updatedAt = new Date();
    await this.outcomes.save(outcome);
  }
}

/** Whether an announced outcome already holds an event from `at`. */
function inAnnounced(outcome: TaskOutcomeEntity, at: Date): boolean {
  return outcome.announcedAt !== null && at <= outcome.announcedAt;
}

function count(
  outcome: TaskOutcomeEntity,
  rating: 'good' | 'bad',
  by: number,
): void {
  if (rating === 'good') outcome.feedbackGood += by;
  else outcome.feedbackBad += by;
}
