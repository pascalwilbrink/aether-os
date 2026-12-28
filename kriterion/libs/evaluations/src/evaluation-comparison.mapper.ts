import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@kriterion/core';

import { usdOrNull } from './cost.js';
import { EvaluationComparisonEntity } from './evaluation-comparison.entity.js';

@Injectable()
export class EvaluationComparisonMapper {
  toResponse(
    entity: EvaluationComparisonEntity,
  ): ApiTypes.EvaluationComparisonResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      suiteId: entity.suiteId,
      suiteVersionId: entity.suiteVersionId,
      suiteVersion: entity.suiteVersion,
      agentId: entity.agentId,
      baselineAgentVersionId: entity.baselineAgentVersionId,
      candidateAgentVersionId: entity.candidateAgentVersionId,
      baselineEvaluationId: entity.baselineEvaluationId,
      candidateEvaluationId: entity.candidateEvaluationId,
      serviceAccountId: entity.serviceAccountId,
      repetitions: entity.repetitions,
      heldOutCaseKeys: entity.heldOutCaseKeys,
      status: entity.status,
      verdicts: entity.verdicts,
      maxCostUsd: usdOrNull(entity.maxCostUsd),
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      completedAt: entity.completedAt?.toISOString() ?? null,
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
}
