import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, IsNull, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  AccessControl,
  KriterionEvents,
  Transactional,
  type ApiTypes,
  type HephaestusEvents,
} from '@kriterion/core';

import { EvaluationResultEntity } from './evaluation-result.entity.js';
import { EvaluationEntity } from './evaluation.entity.js';
import { EvaluationCompletedError } from './evaluation.errors.js';
import { EvaluationMapper } from './evaluation.mapper.js';

type Reason = ApiTypes.EvaluationCancellation['reason'];

/**
 * Cancelling evaluations (`../CLAUDE.md`, Evaluations): the evaluation
 * becomes `cancelled` at once, and Hephaestus gets a `task.cancel` command
 * (through the outbox, in the same transaction) for each of its tasks that
 * hasn't finished. Tasks Hephaestus announces later are cancelled as they
 * come in (`EvaluationProgress`). Its results keep following their tasks,
 * so the summary stays true.
 */
@Injectable()
export class EvaluationCancellations {
  constructor(
    @InjectRepository(EvaluationEntity)
    private readonly evaluations: Repository<EvaluationEntity>,
    @InjectRepository(EvaluationResultEntity)
    private readonly results: Repository<EvaluationResultEntity>,
    private readonly mapper: EvaluationMapper,
    private readonly access: AccessControl,
    private readonly events: KriterionEvents,
  ) {}

  /** Someone cancels it: idempotent; a completed one is `EVALUATION_COMPLETED`. */
  @Transactional()
  async cancel(
    organizationId: string,
    projectId: string,
    evaluationId: string,
  ): Promise<ApiTypes.EvaluationResponse> {
    const evaluation = await this.evaluations.findOne({
      where: { id: evaluationId, organizationId, projectId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!evaluation) {
      throw new NotFoundException(`Evaluation ${evaluationId} not found`);
    }
    if (evaluation.status === 'completed') {
      throw new EvaluationCompletedError(evaluationId);
    }
    if (evaluation.status === 'running') {
      await this.cancelLocked(
        evaluation,
        'requested',
        this.access.principal().sub,
      );
    }
    return this.mapper.toResponse(evaluation);
  }

  /**
   * Cancels a running evaluation the caller holds the row lock of, in the
   * caller's transaction.
   */
  async cancelLocked(
    evaluation: EvaluationEntity,
    reason: Reason,
    cancelledBy: string,
  ): Promise<void> {
    evaluation.status = 'cancelled';
    evaluation.cancelReason = reason;
    evaluation.cancelledBy = cancelledBy;
    evaluation.cancelledAt = new Date();
    await this.evaluations.save(evaluation);
    const unfinished = await this.results.find({
      where: {
        evaluationId: evaluation.id,
        status: In(['pending', 'running']),
        taskId: Not(IsNull()),
      },
      select: { taskId: true },
    });
    for (const { taskId } of unfinished) {
      if (taskId) await this.cancelTask(evaluation, taskId);
    }
    const { costUsd, maxCostUsd } = this.mapper.toResponse(evaluation);
    await this.events.emit({
      eventType: 'evaluation.cancelled',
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
        reason,
        cancelledBy,
        costUsd,
        maxCostUsd,
      },
    });
  }

  /** Asks Hephaestus to cancel one of the evaluation's tasks. */
  async cancelTask(
    evaluation: Pick<EvaluationEntity, 'organizationId' | 'projectId'>,
    taskId: string,
  ): Promise<void> {
    const eventId = uuidv7();
    await this.events.send<HephaestusEvents.TaskCancel>('hephaestus', {
      eventId,
      eventType: 'task.cancel',
      aggregateId: taskId,
      aggregateVersion: 1,
      organizationId: evaluation.organizationId,
      projectId: evaluation.projectId,
      payload: { taskId, reason: 'evaluation cancelled' },
    });
  }
}
