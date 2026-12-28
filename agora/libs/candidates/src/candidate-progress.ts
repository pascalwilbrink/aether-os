import { Injectable } from '@nestjs/common';

import {
  OnDomainEvent,
  Transactional,
  type DomainEvent,
  type KriterionEvents,
} from '@agora/core';

import { CandidateTrials } from './candidate-trials.js';
import type { SkillCandidateComparisonEntity } from './skill-candidate-comparison.entity.js';
import { SkillCandidatesService } from './skill-candidates.service.js';

/** Kriterion's events Agora follows its comparisons with. */
export const KRITERION_SUBSCRIPTIONS = [
  'evaluation-comparison.started',
  'evaluation-comparison.completed',
  'evaluation-comparison.cancelled',
  'evaluation-comparison.create-rejected',
] as const;

/**
 * Kriterion's answers to the comparisons Agora asked for, matched by
 * `idempotencyKey` (the command's ID; anyone else's are ignored), each
 * under the candidate's lock, so the last comparison to end settles the
 * revision (`SkillCandidatesService.settleEvaluation`). An ended
 * comparison stays as it ended.
 */
@Injectable()
export class CandidateProgress {
  constructor(
    private readonly trials: CandidateTrials,
    private readonly candidates: SkillCandidatesService,
  ) {}

  @OnDomainEvent('kriterion.evaluation-comparison.started')
  @Transactional()
  async onStarted(
    event: DomainEvent<KriterionEvents.EvaluationComparisonStarted>,
  ): Promise<void> {
    await this.apply(event.payload.idempotencyKey, (row) => {
      row.comparisonId = event.payload.comparisonId;
      if (row.status === 'requested') row.status = 'running';
    });
  }

  @OnDomainEvent('kriterion.evaluation-comparison.completed')
  @Transactional()
  async onCompleted(
    event: DomainEvent<KriterionEvents.EvaluationComparisonCompleted>,
  ): Promise<void> {
    const { payload } = event;
    await this.apply(payload.idempotencyKey, (row) => {
      row.comparisonId = payload.comparisonId;
      row.status = 'completed';
      row.verdicts = {
        cases: payload.cases,
        passRate: payload.passRate,
        firstRoundPassRate: payload.firstRoundPassRate,
        meanJudgeScore: payload.meanJudgeScore,
        meanRounds: payload.meanRounds,
      };
    });
  }

  @OnDomainEvent('kriterion.evaluation-comparison.cancelled')
  @Transactional()
  async onCancelled(
    event: DomainEvent<KriterionEvents.EvaluationComparisonCancelled>,
  ): Promise<void> {
    await this.apply(event.payload.idempotencyKey, (row) => {
      row.comparisonId = event.payload.comparisonId;
      row.status = 'cancelled';
      row.code = event.payload.reason;
    });
  }

  @OnDomainEvent('kriterion.evaluation-comparison.create-rejected')
  @Transactional()
  async onRejected(
    event: DomainEvent<KriterionEvents.EvaluationComparisonCreateRejected>,
  ): Promise<void> {
    await this.apply(event.payload.idempotencyKey, (row) => {
      row.status = 'rejected';
      row.code = event.payload.code;
      row.message = event.payload.message;
    });
  }

  private async apply(
    key: string | null | undefined,
    change: (row: SkillCandidateComparisonEntity) => void,
  ): Promise<void> {
    const found = await this.trials.find(key);
    if (!found) return;
    await this.candidates.lock(found.organizationId, found.candidateId);
    const row = (await this.trials.find(key))!;
    if (
      row.status === 'completed' ||
      row.status === 'cancelled' ||
      row.status === 'rejected'
    ) {
      return;
    }
    change(row);
    await this.trials.save(row);
    await this.candidates.settleEvaluation(
      row.organizationId,
      row.candidateId,
      row.revision,
    );
  }
}
