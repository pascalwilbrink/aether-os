import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { CreatePolicySetRequest } from './dto/create-policy-set.request.js';
import type { PolicySetResponse } from './dto/policy-set.response.js';
import { PolicySetEntity } from './policy-set.entity.js';

@Injectable()
export class PolicySetMapper {
  /** A new, active set without versions; its ID (UUIDv7) is generated here. */
  toEntity(
    dto: CreatePolicySetRequest,
    organizationId: string,
    createdBy: string,
    now: Date,
  ): PolicySetEntity {
    return Object.assign(new PolicySetEntity(), {
      id: uuidv7(),
      organizationId,
      scope: dto.scope,
      projectId: dto.scope === 'project' ? (dto.projectId ?? null) : null,
      name: dto.name,
      description: dto.description,
      status: 'active',
      publishedVersionId: null,
      version: 1,
      createdBy,
      createdAt: now,
      updatedAt: now,
    } satisfies PolicySetEntity);
  }

  toResponse(entity: PolicySetEntity): PolicySetResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      scope: entity.scope,
      projectId: entity.projectId,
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
