import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@ergon/core';

import type { ArtifactReference } from './domain/index.js';
import {
  WorkArtifactEntity,
  WorkArtifactLinkEntity,
  type WorkItemEntity,
} from './entities/index.js';

/** Artifacts and their links, entity ↔ API. */
@Injectable()
export class WorkArtifactMapper {
  toArtifactEntity(
    organizationId: string,
    reference: ArtifactReference,
    title: string,
    createdBy: ApiTypes.Actor | null,
    now: Date,
  ): WorkArtifactEntity {
    return Object.assign(new WorkArtifactEntity(), {
      id: uuidv7(),
      organizationId,
      kind: reference.kind,
      externalKey: reference.externalKey,
      title,
      fileId: reference.fileId,
      repository: reference.repository,
      number: reference.number,
      knowledgeItemId: reference.knowledgeItemId,
      taskId: reference.taskId,
      artifactId: reference.artifactId,
      url: reference.url,
      state: null,
      stateUpdatedAt: null,
      stateVersion: null,
      createdBy,
      createdAt: now,
    } satisfies WorkArtifactEntity);
  }

  toLinkEntity(
    item: Pick<WorkItemEntity, 'id' | 'organizationId'>,
    artifact: WorkArtifactEntity,
    role: ApiTypes.WorkArtifactRole,
    linkedBy: ApiTypes.Actor | null,
    now: Date,
  ): WorkArtifactLinkEntity {
    return Object.assign(new WorkArtifactLinkEntity(), {
      id: uuidv7(),
      organizationId: item.organizationId,
      workItemId: item.id,
      artifactId: artifact.id,
      role,
      linkedBy,
      linkedAt: now,
    } satisfies WorkArtifactLinkEntity);
  }

  toArtifactResponse(
    entity: WorkArtifactEntity,
  ): ApiTypes.WorkArtifactResponse {
    return {
      id: entity.id,
      kind: entity.kind,
      title: entity.title,
      fileId: entity.fileId,
      repository: entity.repository,
      number: entity.number,
      knowledgeItemId: entity.knowledgeItemId,
      taskId: entity.taskId,
      artifactId: entity.artifactId,
      url: entity.url,
      state: entity.state,
      stateUpdatedAt: entity.stateUpdatedAt?.toISOString() ?? null,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
    };
  }

  toLinkResponse(
    link: WorkArtifactLinkEntity,
    artifact: WorkArtifactEntity,
  ): ApiTypes.WorkArtifactLinkResponse {
    return {
      id: link.id,
      workItemId: link.workItemId,
      role: link.role,
      linkedBy: link.linkedBy,
      linkedAt: link.linkedAt.toISOString(),
      artifact: this.toArtifactResponse(artifact),
    };
  }
}
