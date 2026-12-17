import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@ergon/core';

import { WorkTemplateEntity } from './entities/index.js';

type Part = ApiTypes.WorkTemplatePart;

@Injectable()
export class WorkTemplateMapper {
  toEntity(
    organizationId: string,
    request: ApiTypes.WorkTemplateRequest,
    createdBy: ApiTypes.Actor,
    now: Date,
  ): WorkTemplateEntity {
    const projectId = request.projectId ?? null;
    return Object.assign(new WorkTemplateEntity(), {
      id: uuidv7(),
      organizationId,
      projectId,
      scopeId: projectId ?? organizationId,
      ...this.content(request),
      status: 'active',
      createdBy,
      createdAt: now,
      updatedAt: now,
      version: 1,
    } satisfies WorkTemplateEntity);
  }

  /** What `PUT` replaces. */
  content(
    request: ApiTypes.WorkTemplateUpdate,
  ): Pick<WorkTemplateEntity, 'name' | 'description' | 'content'> {
    return {
      name: request.name.trim(),
      description: request.description ?? '',
      content: request.content,
    };
  }

  toResponse(entity: WorkTemplateEntity): ApiTypes.WorkTemplateResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      name: entity.name,
      description: entity.description,
      content: entity.content,
      status: entity.status,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      version: entity.version,
    };
  }

  toPayload(entity: WorkTemplateEntity) {
    return {
      templateId: entity.id,
      projectId: entity.projectId,
      name: entity.name,
      status: entity.status,
    };
  }

  /**
   * The work item a template's content (or one of its parts) makes: the
   * template's fields, with the request's in their place.
   */
  workItemRequest(
    part: Part,
    request: ApiTypes.WorkFromTemplateRequest,
    place: { projectId?: string | null; parentId?: string | null },
  ): ApiTypes.WorkItemRequest {
    return {
      ...place,
      status: request.status,
      source: request.source,
      type: part.type,
      title: part.title,
      description: part.description,
      priority: part.priority,
      needsReview: part.needsReview,
      requirements: part.requirements,
      expectedOutcome: part.expectedOutcome,
      constraints: part.constraints,
      acceptanceCriteria: part.acceptanceCriteria,
      dueAt: request.dueAt,
      departmentId: request.departmentId,
      teamId: request.teamId,
    };
  }
}
