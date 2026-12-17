import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@ergon/core';

import {
  WorkCommentEntity,
  WorkCommentRevisionEntity,
  type WorkItemEntity,
} from './entities/index.js';

/** Comments and their revisions, entity ↔ API. */
@Injectable()
export class WorkCommentMapper {
  toEntity(
    item: Pick<WorkItemEntity, 'id' | 'organizationId'>,
    body: string,
    author: ApiTypes.Actor,
    now: Date,
  ): WorkCommentEntity {
    return Object.assign(new WorkCommentEntity(), {
      id: uuidv7(),
      organizationId: item.organizationId,
      workItemId: item.id,
      body,
      author,
      version: 1,
      createdAt: now,
      bodyWrittenAt: now,
      editedAt: null,
      deletedAt: null,
      deletedBy: null,
    } satisfies WorkCommentEntity);
  }

  /** The comment's current text, kept before it's replaced. */
  toRevisionEntity(comment: WorkCommentEntity): WorkCommentRevisionEntity {
    return Object.assign(new WorkCommentRevisionEntity(), {
      id: uuidv7(),
      organizationId: comment.organizationId,
      commentId: comment.id,
      version: comment.version,
      body: comment.body ?? '',
      createdAt: comment.bodyWrittenAt,
    } satisfies WorkCommentRevisionEntity);
  }

  toResponse(entity: WorkCommentEntity): ApiTypes.WorkCommentResponse {
    return {
      id: entity.id,
      workItemId: entity.workItemId,
      body: entity.body,
      author: entity.author,
      version: entity.version,
      createdAt: entity.createdAt.toISOString(),
      editedAt: entity.editedAt?.toISOString() ?? null,
      deletedAt: entity.deletedAt?.toISOString() ?? null,
      deletedBy: entity.deletedBy,
    };
  }

  toRevisionResponse(
    entity: WorkCommentRevisionEntity,
  ): ApiTypes.WorkCommentRevisionResponse {
    return {
      version: entity.version,
      body: entity.body,
      createdAt: entity.createdAt.toISOString(),
    };
  }
}
