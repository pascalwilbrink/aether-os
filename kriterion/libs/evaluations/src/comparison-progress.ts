import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import { KriterionEvents, type ApiTypes } from '@kriterion/core';

import { EvaluationComparisonEntity } from './evaluation-comparison.entity.js';
import { EvaluationResultEntity } from './evaluation-result.entity.js';
import { EvaluationEntity } from './evaluation.entity.js';
import { pairCases, verdicts } from './paired.js';

/**
 * Ends comparisons as their evaluations end, in the caller's transaction
 * (`EvaluationProgress` when an evaluation completes,
 * `EvaluationCancellations` when one is cancelled): the second side to
 * complete completes the comparison with its paired verdicts
 * (`evaluation-comparison.completed`); a side cancelled cancels it
 * (`evaluation-comparison.cancelled`; the cancellations cancel the other
 * side).
 */
@Injectable()
export class ComparisonProgress {
  constructor(
    @InjectRepository(EvaluationComparisonEntity)
    private readonly comparisons: Repository<EvaluationComparisonEntity>,
    @InjectRepository(EvaluationEntity)
    private readonly evaluations: Repository<EvaluationEntity>,
    @InjectRepository(EvaluationResultEntity)
    private readonly results: Repository<EvaluationResultEntity>,
    private readonly events: KriterionEvents,
  ) {}

  /** One of a comparison's evaluations completed. */
  async sideCompleted(evaluation: EvaluationEntity): Promise<void> {
    const comparison = await this.running(evaluation);
    if (!comparison) return;
    const sides = await this.evaluations.findBy({
      id: In([
        comparison.baselineEvaluationId,
        comparison.candidateEvaluationId,
      ]),
    });
    // The other side is read as committed; the one completing now as given.
    const done = sides.every(
      (side) => side.id === evaluation.id || side.status === 'completed',
    );
    if (!done) return;
    const results = await this.results.find({
      where: {
        evaluationId: In([
          comparison.baselineEvaluationId,
          comparison.candidateEvaluationId,
        ]),
      },
    });
    comparison.verdicts = verdicts(
      pairCases(
        results.filter(
          (result) => result.evaluationId === comparison.baselineEvaluationId,
        ),
        results.filter(
          (result) => result.evaluationId === comparison.candidateEvaluationId,
        ),
      ),
    );
    comparison.status = 'completed';
    comparison.completedAt = new Date();
    await this.comparisons.save(comparison);
    await this.events.emit({
      eventType: 'evaluation-comparison.completed',
      aggregateId: comparison.id,
      aggregateVersion: 2,
      organizationId: comparison.organizationId,
      projectId: comparison.projectId,
      payload: {
        comparisonId: comparison.id,
        idempotencyKey: comparison.idempotencyKey,
        suiteId: comparison.suiteId,
        suiteVersionId: comparison.suiteVersionId,
        agentId: comparison.agentId,
        baselineAgentVersionId: comparison.baselineAgentVersionId,
        candidateAgentVersionId: comparison.candidateAgentVersionId,
        ...summaryOf(comparison.verdicts),
      },
    });
  }

  /** One of a comparison's evaluations was cancelled. */
  async sideCancelled(
    evaluation: EvaluationEntity,
    reason: NonNullable<EvaluationComparisonEntity['cancelReason']>,
    cancelledBy: string,
  ): Promise<void> {
    const comparison = await this.running(evaluation);
    if (!comparison) return;
    comparison.status = 'cancelled';
    comparison.cancelReason = reason;
    comparison.cancelledBy = cancelledBy;
    comparison.cancelledAt = new Date();
    await this.comparisons.save(comparison);
    await this.events.emit({
      eventType: 'evaluation-comparison.cancelled',
      aggregateId: comparison.id,
      aggregateVersion: 2,
      organizationId: comparison.organizationId,
      projectId: comparison.projectId,
      payload: {
        comparisonId: comparison.id,
        idempotencyKey: comparison.idempotencyKey,
        agentId: comparison.agentId,
        baselineAgentVersionId: comparison.baselineAgentVersionId,
        candidateAgentVersionId: comparison.candidateAgentVersionId,
        reason,
        cancelledBy,
      },
    });
  }

  /** The evaluation's comparison, locked, if it's still running. */
  private async running(
    evaluation: EvaluationEntity,
  ): Promise<EvaluationComparisonEntity | null> {
    if (!evaluation.comparisonId) return null;
    const comparison = await this.comparisons.findOne({
      where: { id: evaluation.comparisonId },
      lock: { mode: 'pessimistic_write' },
    });
    return comparison?.status === 'running' ? comparison : null;
  }
}

function summaryOf(v: ApiTypes.ComparisonVerdicts) {
  return {
    cases: v.cases,
    passRate: v.passRate.verdict,
    firstRoundPassRate: v.firstRoundPassRate.verdict,
    meanJudgeScore: v.meanJudgeScore.verdict,
    meanRounds: v.meanRounds.verdict,
  };
}
