import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { CreateEvaluatorRequest } from './dto/create-evaluator.request.js';
import type { EvaluatorResponse } from './dto/evaluator.response.js';
import { EvaluatorEntity } from './evaluator.entity.js';

@Injectable()
export class EvaluatorMapper {
  /** A new, active evaluator without versions; its ID (UUIDv7) is generated here. */
  toEntity(
    dto: CreateEvaluatorRequest,
    organizationId: string,
    createdBy: string,
    now: Date,
  ): EvaluatorEntity {
    return Object.assign(new EvaluatorEntity(), {
      id: uuidv7(),
      organizationId,
      name: dto.name,
      description: dto.description,
      status: 'active',
      publishedVersionId: null,
      version: 1,
      createdBy,
      createdAt: now,
      updatedAt: now,
    } satisfies EvaluatorEntity);
  }

  toResponse(entity: EvaluatorEntity): EvaluatorResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      name: entity.name,
      description: entity.description,
      status: entity.status,
      publishedVersionId: entity.publishedVersionId,
      version: entity.version,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }
}
