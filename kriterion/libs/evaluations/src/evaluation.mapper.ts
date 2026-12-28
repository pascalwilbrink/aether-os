import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@kriterion/core';

import type { EvaluationRequest } from './dto/evaluation.request.js';
import { EvaluationResultEntity } from './evaluation-result.entity.js';
import { EvaluationEntity } from './evaluation.entity.js';
import { usdOrNull } from './cost.js';
import { summarize } from './summary.js';

@Injectable()
export class EvaluationMapper {
  /** A running evaluation; its ID (UUIDv7) is generated here. */
  toEntity(
    dto: EvaluationRequest,
    scope: {
      organizationId: string;
      projectId: string;
      suiteVersionId: string;
      suiteVersion: number;
      results: number;
    },
    idempotencyKey: string,
    createdBy: string,
    now: Date,
  ): EvaluationEntity {
    return Object.assign(new EvaluationEntity(), {
      id: uuidv7(),
      organizationId: scope.organizationId,
      projectId: scope.projectId,
      comparisonId: null,
      leftOutCaseKeys: [],
      suiteId: dto.suiteId,
      suiteVersionId: scope.suiteVersionId,
      suiteVersion: scope.suiteVersion,
      agentId: dto.agentId,
      agentVersionId: dto.agentVersionId,
      serviceAccountId: dto.serviceAccountId,
      repetitions: dto.repetitions,
      status: 'running',
      summary: summarize(
        Array.from({ length: scope.results }, () => ({
          status: 'pending' as const,
          rounds: 0,
          firstRoundPassed: null,
          judgeScore: null,
        })),
      ),
      idempotencyKey,
      createdBy,
      createdAt: now,
      completedAt: null,
      maxCostUsd: dto.maxCostUsd ?? null,
      costUsd: null,
      costCheckedAt: null,
      cancelReason: null,
      cancelledBy: null,
      cancelledAt: null,
    } satisfies EvaluationEntity);
  }

  /** A pending result; its ID (UUIDv7) is the command's `eventId`. */
  toResultEntity(
    evaluation: EvaluationEntity,
    caseKey: string,
    repetition: number,
    ordinal: number,
  ): EvaluationResultEntity {
    return Object.assign(new EvaluationResultEntity(), {
      id: uuidv7(),
      evaluationId: evaluation.id,
      organizationId: evaluation.organizationId,
      ordinal,
      caseKey,
      repetition,
      status: 'pending',
      taskId: null,
      failureReason: null,
      rejection: null,
      rounds: 0,
      firstRoundPassed: null,
      judgeScore: null,
      finishedAt: null,
    } satisfies EvaluationResultEntity);
  }

  toResponse(entity: EvaluationEntity): ApiTypes.EvaluationResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      comparisonId: entity.comparisonId,
      leftOutCaseKeys: entity.leftOutCaseKeys,
      suiteId: entity.suiteId,
      suiteVersionId: entity.suiteVersionId,
      suiteVersion: entity.suiteVersion,
      agentId: entity.agentId,
      agentVersionId: entity.agentVersionId,
      serviceAccountId: entity.serviceAccountId,
      repetitions: entity.repetitions,
      status: entity.status,
      summary: entity.summary,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      completedAt: entity.completedAt?.toISOString() ?? null,
      maxCostUsd: usdOrNull(entity.maxCostUsd),
      costUsd: usdOrNull(entity.costUsd),
      costCheckedAt: entity.costCheckedAt?.toISOString() ?? null,
      cancellation:
        entity.cancelReason && entity.cancelledBy && entity.cancelledAt
          ? {
              reason: entity.cancelReason,
              cancelledBy: entity.cancelledBy,
              cancelledAt: entity.cancelledAt.toISOString(),
            }
          : null,
    };
  }

  toResultResponse(
    entity: EvaluationResultEntity,
  ): ApiTypes.EvaluationResultResponse {
    return {
      id: entity.id,
      evaluationId: entity.evaluationId,
      caseKey: entity.caseKey,
      repetition: entity.repetition,
      status: entity.status,
      taskId: entity.taskId,
      failureReason: entity.failureReason,
      rejection: entity.rejection,
      rounds: entity.rounds,
      firstRoundPassed: entity.firstRoundPassed,
      judgeScore: entity.judgeScore,
      finishedAt: entity.finishedAt?.toISOString() ?? null,
    };
  }
}
