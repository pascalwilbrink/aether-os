import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@kriterion/core';

import type { SuiteVersionResponse } from './dto/suite-version.response.js';
import { SuiteVersionEntity } from './suite-version.entity.js';

@Injectable()
export class SuiteVersionMapper {
  /** A new version with the given number; its ID (UUIDv7) is generated here. */
  toEntity(
    cases: ApiTypes.SuiteCase[],
    suite: { organizationId: string; suiteId: string },
    version: number,
    createdBy: string,
    now: Date,
  ): SuiteVersionEntity {
    return Object.assign(new SuiteVersionEntity(), {
      id: uuidv7(),
      suiteId: suite.suiteId,
      organizationId: suite.organizationId,
      version,
      cases,
      createdBy,
      createdAt: now,
    } satisfies SuiteVersionEntity);
  }

  toResponse(entity: SuiteVersionEntity): SuiteVersionResponse {
    return {
      id: entity.id,
      suiteId: entity.suiteId,
      organizationId: entity.organizationId,
      version: entity.version,
      cases: entity.cases,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
    };
  }
}
