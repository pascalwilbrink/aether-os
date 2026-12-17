import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@ergon/core';

import { WorkQueueEntity } from './entities/index.js';

@Injectable()
export class WorkQueueMapper {
  toEntity(
    organizationId: string,
    request: ApiTypes.WorkQueueRequest,
    createdBy: ApiTypes.Actor,
    now: Date,
  ): WorkQueueEntity {
    const projectId = request.projectId ?? null;
    return Object.assign(new WorkQueueEntity(), {
      id: uuidv7(),
      organizationId,
      projectId,
      scopeId: projectId ?? organizationId,
      ...this.content(request),
      createdBy,
      createdAt: now,
      updatedAt: now,
      version: 1,
    } satisfies WorkQueueEntity);
  }

  /** What `PUT` replaces. */
  content(
    request: ApiTypes.WorkQueueUpdate,
  ): Pick<WorkQueueEntity, 'name' | 'description' | 'owner' | 'filter'> {
    return {
      name: request.name.trim(),
      description: request.description ?? '',
      owner: request.owner ?? null,
      filter: request.filter,
    };
  }

  toResponse(entity: WorkQueueEntity): ApiTypes.WorkQueueResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      name: entity.name,
      description: entity.description,
      owner: entity.owner,
      filter: entity.filter,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      version: entity.version,
    };
  }

  toPayload(entity: WorkQueueEntity) {
    return {
      queueId: entity.id,
      projectId: entity.projectId,
      name: entity.name,
      owner: entity.owner,
    };
  }
}
