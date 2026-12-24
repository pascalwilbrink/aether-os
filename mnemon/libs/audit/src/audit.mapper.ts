import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@mnemon/core';

import type { AuditEntryEntity } from './audit-entry.entity.js';

/** Entity → API response. */
@Injectable()
export class AuditMapper {
  toResponse(entity: AuditEntryEntity): ApiTypes.AuditEntry {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      service: entity.service,
      eventType: entity.eventType,
      schemaVersion: entity.schemaVersion,
      aggregateId: entity.aggregateId,
      aggregateVersion: entity.aggregateVersion,
      actor:
        entity.actorSub && entity.actorType
          ? {
              sub: entity.actorSub,
              type: entity.actorType,
              actedFor: entity.actorActedFor,
            }
          : null,
      occurredAt: entity.occurredAt.toISOString(),
      recordedAt: entity.recordedAt.toISOString(),
      payload: entity.payload,
      payloadTruncated: entity.payloadTruncated,
    };
  }
}
