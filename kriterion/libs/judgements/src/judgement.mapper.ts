import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { JudgementResponse } from './dto/judgement.response.js';
import { JudgementEntity } from './judgement.entity.js';

@Injectable()
export class JudgementMapper {
  /** A judgement as it's kept; its ID (UUIDv7) is generated here. */
  toEntity(fields: Omit<JudgementEntity, 'id' | 'passed'>): JudgementEntity {
    return Object.assign(new JudgementEntity(), {
      ...fields,
      id: uuidv7(),
      passed: fields.score >= fields.threshold,
    } satisfies JudgementEntity);
  }

  toResponse(entity: JudgementEntity): JudgementResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      taskId: entity.taskId,
      executionId: entity.executionId,
      round: entity.round,
      criterionKey: entity.criterionKey,
      evaluatorId: entity.evaluatorId,
      evaluatorVersionId: entity.evaluatorVersionId,
      threshold: entity.threshold,
      score: entity.score,
      passed: entity.passed,
      reasoning: entity.reasoning,
      model: entity.model,
      usage: {
        inputTokens: entity.inputTokens,
        outputTokens: entity.outputTokens,
      },
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
    };
  }
}
