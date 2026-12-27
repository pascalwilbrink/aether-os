import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@initium/core';

import type { PlanApplicationEntity } from './plan-application.entity.js';
import { NEW_REPOSITORY_KEY, referencedStep } from './steps.js';

@Injectable()
export class PlanApplicationsMapper {
  toResponse(entity: PlanApplicationEntity): ApiTypes.PlanApplicationResponse {
    const made = (key: string) =>
      entity.steps.find((step) => step.key === key)?.resourceId ?? null;
    const projectStep = referencedStep(entity.projectRef);
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      planId: entity.planId,
      status: entity.status,
      projectId: projectStep ? made(projectStep) : entity.projectRef,
      taskId:
        entity.steps.find(
          (step) => step.service === 'hephaestus' && step.type === 'task',
        )?.resourceId ?? null,
      serviceAccountId: entity.serviceAccountId,
      repositoryId: entity.repositoryId ?? made(NEW_REPOSITORY_KEY),
      steps: entity.steps.map((step) => ({
        key: step.key,
        service: step.service,
        type: step.type,
        status: step.status,
        resourceId: step.resourceId,
        versionId: step.versionId,
        error: step.error,
      })),
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      completedAt: entity.completedAt?.toISOString() ?? null,
    };
  }
}
