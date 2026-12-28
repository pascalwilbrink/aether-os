import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { CreateSuiteRequest } from './dto/create-suite.request.js';
import type { SuiteResponse } from './dto/suite.response.js';
import { SuiteEntity } from './suite.entity.js';

@Injectable()
export class SuiteMapper {
  /** A new, active suite without versions; its ID (UUIDv7) is generated here. */
  toEntity(
    dto: CreateSuiteRequest,
    organizationId: string,
    createdBy: string,
    now: Date,
    sourceCommandId: string | null = null,
  ): SuiteEntity {
    return Object.assign(new SuiteEntity(), {
      id: uuidv7(),
      organizationId,
      name: dto.name,
      description: dto.description,
      status: 'active',
      latestVersion: 0,
      version: 1,
      createdBy,
      sourceCommandId,
      createdAt: now,
      updatedAt: now,
    } satisfies SuiteEntity);
  }

  toResponse(entity: SuiteEntity): SuiteResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      name: entity.name,
      description: entity.description,
      status: entity.status,
      latestVersion: entity.latestVersion,
      version: entity.version,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }
}
