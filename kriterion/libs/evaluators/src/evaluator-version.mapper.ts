import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { EvaluatorVersionRequest } from './dto/evaluator-version.request.js';
import type { EvaluatorVersionResponse } from './dto/evaluator-version.response.js';
import { EvaluatorVersionEntity } from './evaluator-version.entity.js';

@Injectable()
export class EvaluatorVersionMapper {
  /** A new draft with the given number; its ID (UUIDv7) is generated here. */
  toEntity(
    dto: EvaluatorVersionRequest,
    evaluator: { organizationId: string; evaluatorId: string },
    version: number,
    createdBy: string,
    now: Date,
  ): EvaluatorVersionEntity {
    return Object.assign(new EvaluatorVersionEntity(), {
      id: uuidv7(),
      evaluatorId: evaluator.evaluatorId,
      organizationId: evaluator.organizationId,
      version,
      status: 'draft',
      rubric: dto.rubric,
      model: dto.model,
      passThreshold: dto.passThreshold,
      createdBy,
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
      revision: 1,
    } satisfies EvaluatorVersionEntity);
  }

  toResponse(entity: EvaluatorVersionEntity): EvaluatorVersionResponse {
    return {
      id: entity.id,
      evaluatorId: entity.evaluatorId,
      organizationId: entity.organizationId,
      version: entity.version,
      status: entity.status,
      rubric: entity.rubric,
      model: entity.model,
      passThreshold: entity.passThreshold,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      publishedAt: entity.publishedAt?.toISOString() ?? null,
      revision: entity.revision,
    };
  }
}
