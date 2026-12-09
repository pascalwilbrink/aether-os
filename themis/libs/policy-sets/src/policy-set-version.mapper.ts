import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { PolicySetVersionRequest } from './dto/policy-set-version.request.js';
import type { PolicySetVersionResponse } from './dto/policy-set-version.response.js';
import { PolicySetVersionEntity } from './policy-set-version.entity.js';

@Injectable()
export class PolicySetVersionMapper {
  /** A new draft with the given number; its ID (UUIDv7) is generated here. */
  toEntity(
    dto: PolicySetVersionRequest,
    set: { organizationId: string; policySetId: string },
    version: number,
    createdBy: string,
    now: Date,
  ): PolicySetVersionEntity {
    return Object.assign(new PolicySetVersionEntity(), {
      id: uuidv7(),
      policySetId: set.policySetId,
      organizationId: set.organizationId,
      version,
      status: 'draft',
      modules: dto.modules,
      params: dto.params,
      createdBy,
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
      revision: 1,
    } satisfies PolicySetVersionEntity);
  }

  toResponse(entity: PolicySetVersionEntity): PolicySetVersionResponse {
    return {
      id: entity.id,
      policySetId: entity.policySetId,
      organizationId: entity.organizationId,
      version: entity.version,
      status: entity.status,
      modules: entity.modules,
      params: entity.params,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      publishedAt: entity.publishedAt?.toISOString() ?? null,
      revision: entity.revision,
    };
  }
}
