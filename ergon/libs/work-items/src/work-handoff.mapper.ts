import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@ergon/core';

import { WorkHandoffEntity, type WorkItemEntity } from './entities/index.js';

/** Handoffs between the API, the database and events. */
@Injectable()
export class WorkHandoffMapper {
  toEntity(
    item: WorkItemEntity,
    request: ApiTypes.WorkHandoffRequest,
    from: ApiTypes.AssigneeRef | null,
    requestedBy: ApiTypes.Actor,
    now: Date,
  ): WorkHandoffEntity {
    return Object.assign(new WorkHandoffEntity(), {
      id: uuidv7(),
      organizationId: item.organizationId,
      workItemId: item.id,
      kind: request.kind,
      from,
      toKind: request.to.kind,
      toId: request.to.id,
      toVersionId: request.to.versionId ?? null,
      reason: request.reason,
      status: 'requested',
      requestedBy,
      requestedAt: now,
      resolvedBy: null,
      resolvedAt: null,
      comment: null,
      assignmentId: null,
      version: 1,
    } satisfies WorkHandoffEntity);
  }

  to(entity: WorkHandoffEntity): ApiTypes.AssigneeRef {
    return {
      kind: entity.toKind,
      id: entity.toId,
      versionId: entity.toVersionId,
    };
  }

  toResponse(entity: WorkHandoffEntity): ApiTypes.WorkHandoffResponse {
    return {
      id: entity.id,
      workItemId: entity.workItemId,
      kind: entity.kind,
      from: entity.from,
      to: this.to(entity),
      reason: entity.reason,
      status: entity.status,
      requestedBy: entity.requestedBy,
      requestedAt: entity.requestedAt.toISOString(),
      resolvedBy: entity.resolvedBy,
      resolvedAt: entity.resolvedAt?.toISOString() ?? null,
      comment: entity.comment,
      assignmentId: entity.assignmentId,
      version: entity.version,
    };
  }

  /** The handoff in `work-handoff.*` events. */
  toPayload(item: WorkItemEntity, entity: WorkHandoffEntity) {
    return {
      handoffId: entity.id,
      workItemId: item.id,
      workItemTitle: item.title,
      kind: entity.kind,
      from: entity.from,
      to: this.to(entity),
      reason: entity.reason,
      status: entity.status,
      assignmentId: entity.assignmentId,
    };
  }
}
