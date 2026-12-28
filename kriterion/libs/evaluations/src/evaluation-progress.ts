import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  KriterionEvents,
  OnDomainEvent,
  Transactional,
  type DomainEvent,
  type HephaestusEvents,
} from '@kriterion/core';
import { JudgementsService } from '@kriterion/judgements';

import { ComparisonProgress } from './comparison-progress.js';
import { EvaluationCancellations } from './evaluation-cancellations.js';
import { EvaluationResultEntity } from './evaluation-result.entity.js';
import { EvaluationEntity } from './evaluation.entity.js';
import { TaskNotSeenYetError } from './evaluation.errors.js';
import { isFinal, summarize } from './summary.js';

/** Hephaestus's events Kriterion follows its evaluations' tasks with. */
export const HEPHAESTUS_SUBSCRIPTIONS = [
  'task.created',
  'task.create-rejected',
  'task.verified',
  'task.succeeded',
  'task.failed',
  'task.cancelled',
  'task.awaiting-review',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Kriterion's `sub` as the sender of its commands: the tasks' `requestedBy`. */
const KRITERION = 'kriterion';

type Final = Extract<
  EvaluationResultEntity['status'],
  'succeeded' | 'failed' | 'cancelled' | 'awaiting_review'
>;

/**
 * Follows Hephaestus's answers and its tasks' events to the evaluation
 * results they're about (through the inbox: each event once, in the
 * handler's transaction). Events about tasks no evaluation asked for are
 * ignored. A result's first final status stays; every change refreshes
 * the evaluation's summary, and the last result to finish completes it
 * (`evaluation.completed`), and a comparison's second side to complete
 * completes it (`ComparisonProgress`).
 */
@Injectable()
export class EvaluationProgress {
  constructor(
    @InjectRepository(EvaluationEntity)
    private readonly evaluations: Repository<EvaluationEntity>,
    @InjectRepository(EvaluationResultEntity)
    private readonly results: Repository<EvaluationResultEntity>,
    private readonly judgements: JudgementsService,
    private readonly events: KriterionEvents,
    private readonly cancellations: EvaluationCancellations,
    private readonly comparisons: ComparisonProgress,
  ) {}

  @OnDomainEvent('hephaestus.task.created')
  @Transactional()
  async onCreated(
    event: DomainEvent<HephaestusEvents.TaskCreated>,
  ): Promise<void> {
    const result = await this.byCommand(
      event.organizationId,
      event.payload.idempotencyKey,
    );
    if (!result || result.status !== 'pending') return;
    result.status = 'running';
    result.taskId = event.payload.taskId;
    const evaluation = await this.save(result);
    // Created after its evaluation was cancelled: cancel it too.
    if (evaluation?.status === 'cancelled') {
      await this.cancellations.cancelTask(evaluation, event.payload.taskId);
    }
  }

  @OnDomainEvent('hephaestus.task.create-rejected')
  @Transactional()
  async onRejected(
    event: DomainEvent<HephaestusEvents.TaskCreateRejected>,
  ): Promise<void> {
    const result = await this.byCommand(
      event.organizationId,
      event.payload.idempotencyKey,
    );
    if (!result || isFinal(result.status)) return;
    result.status = 'rejected';
    result.rejection = {
      code: event.payload.code,
      message: event.payload.message,
    };
    result.finishedAt = new Date(event.occurredAt);
    await this.save(result);
  }

  @OnDomainEvent('hephaestus.task.verified')
  @Transactional()
  async onVerified(
    event: DomainEvent<HephaestusEvents.TaskVerified>,
  ): Promise<void> {
    const result = await this.byTask(event.payload.taskId);
    if (!result || isFinal(result.status)) return;
    result.rounds += 1;
    result.firstRoundPassed ??= event.payload.passed;
    await this.save(result);
  }

  @OnDomainEvent('hephaestus.task.succeeded')
  @Transactional()
  async onSucceeded(
    event: DomainEvent<HephaestusEvents.TaskSucceeded>,
  ): Promise<void> {
    await this.finish(event, event.payload.requestedBy, 'succeeded', null);
  }

  @OnDomainEvent('hephaestus.task.failed')
  @Transactional()
  async onFailed(
    event: DomainEvent<HephaestusEvents.TaskFailed>,
  ): Promise<void> {
    await this.finish(
      event,
      event.payload.requestedBy,
      'failed',
      event.payload.failureReason,
    );
  }

  @OnDomainEvent('hephaestus.task.awaiting-review')
  @Transactional()
  async onAwaitingReview(
    event: DomainEvent<HephaestusEvents.TaskAwaitingReview>,
  ): Promise<void> {
    await this.finish(
      event,
      event.payload.requestedBy,
      'awaiting_review',
      null,
    );
  }

  @OnDomainEvent('hephaestus.task.cancelled')
  @Transactional()
  async onCancelled(
    event: DomainEvent<HephaestusEvents.TaskCancelled>,
  ): Promise<void> {
    // No `requestedBy`: a task not seen yet is ignored.
    await this.finish(event, null, 'cancelled', null);
  }

  /**
   * A task finished. One Kriterion asked for but hasn't heard was created
   * is retried later (`TaskNotSeenYetError`).
   */
  private async finish(
    event: DomainEvent<{ taskId: string }>,
    requestedBy: string | null,
    status: Final,
    failureReason: string | null,
  ): Promise<void> {
    const result = await this.byTask(event.payload.taskId);
    if (!result) {
      if (requestedBy === KRITERION) {
        throw new TaskNotSeenYetError(event.payload.taskId);
      }
      return;
    }
    if (isFinal(result.status)) return;
    result.status = status;
    result.failureReason = failureReason;
    result.finishedAt = new Date(event.occurredAt);
    result.judgeScore = await this.judgements.meanLatestScore(
      result.organizationId,
      event.payload.taskId,
    );
    await this.save(result);
  }

  /**
   * Saves the result and refreshes its evaluation, completing a running
   * one when it's the last (a cancelled one stays cancelled).
   */
  private async save(
    result: EvaluationResultEntity,
  ): Promise<EvaluationEntity | null> {
    await this.results.save(result);
    // Locked, so results finishing at once take turns and one completes it.
    const evaluation = await this.evaluations.findOne({
      where: { id: result.evaluationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!evaluation) return null;
    const results = await this.results.find({
      where: { evaluationId: evaluation.id },
      select: {
        status: true,
        rounds: true,
        firstRoundPassed: true,
        judgeScore: true,
      },
    });
    evaluation.summary = summarize(results);
    const completing =
      evaluation.status === 'running' &&
      results.every((each) => isFinal(each.status));
    if (completing) {
      evaluation.status = 'completed';
      evaluation.completedAt = new Date();
    }
    await this.evaluations.save(evaluation);
    if (completing) {
      await this.events.emit({
        eventType: 'evaluation.completed',
        aggregateId: evaluation.id,
        aggregateVersion: 2,
        organizationId: evaluation.organizationId,
        projectId: evaluation.projectId,
        payload: {
          evaluationId: evaluation.id,
          suiteId: evaluation.suiteId,
          suiteVersionId: evaluation.suiteVersionId,
          agentId: evaluation.agentId,
          agentVersionId: evaluation.agentVersionId,
          summary: evaluation.summary,
        },
      });
      await this.comparisons.sideCompleted(evaluation);
    }
    return evaluation;
  }

  /** The result a command was for (its ID is the command's `eventId`). */
  private async byCommand(
    organizationId: string | null,
    idempotencyKey: string,
  ): Promise<EvaluationResultEntity | null> {
    // A result's ID; any other task's key (a person's own) needn't be a UUID.
    if (!organizationId || !UUID.test(idempotencyKey)) return null;
    return this.results.findOne({
      where: { id: idempotencyKey, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async byTask(taskId: string): Promise<EvaluationResultEntity | null> {
    return this.results.findOne({
      where: { taskId },
      lock: { mode: 'pessimistic_write' },
    });
  }
}
