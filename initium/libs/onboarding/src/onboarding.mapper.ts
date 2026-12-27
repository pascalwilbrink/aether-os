import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@initium/core';

import { nextStep } from './domain/index.js';
import type { OnboardingEntity } from './onboarding.entity.js';

/** Entity → API response. */
@Injectable()
export class OnboardingMapper {
  toResponse(entity: OnboardingEntity): ApiTypes.OnboardingResponse {
    const { steps } = entity;
    return {
      id: entity.id,
      userId: entity.userSub,
      status: entity.status,
      organizationId: entity.organizationId,
      nextStep: entity.status === 'in_progress' ? nextStep(steps) : null,
      steps: {
        organization: { ...steps.organization },
        structure: {
          status: steps.structure.status,
          departments: steps.structure.departments.map((d) => ({
            key: d.key,
            name: d.name,
            slug: d.slug,
            departmentId: d.departmentId,
          })),
          teams: steps.structure.teams.map((t) => ({
            key: t.key,
            name: t.name,
            slug: t.slug,
            departmentKeys: t.departmentKeys,
            teamId: t.teamId,
          })),
        },
        project: {
          status: steps.project.status,
          projectId: steps.project.projectId,
          name: steps.project.name,
          slug: steps.project.slug,
          departmentKey: steps.project.departmentKey,
          starterKit: steps.project.starterKit
            ? {
                versionId: steps.project.starterKit.versionId,
                planId: steps.project.starterKit.planId,
                planApplicationId: steps.project.starterKit.planApplicationId,
                serviceAccountId:
                  steps.project.starterKit.serviceAccountId ?? null,
                setupTaskId: steps.project.starterKit.setupTaskId ?? null,
                repositoryId:
                  steps.project.starterKit.linkedRepositoryId ?? null,
              }
            : null,
        },
        modelKey: { ...steps.modelKey },
        github: { ...steps.github },
        invitations: {
          status: steps.invitations.status,
          invitations: steps.invitations.invitations.map((i) => ({ ...i })),
        },
      },
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      completedAt: entity.completedAt?.toISOString() ?? null,
      version: entity.version,
    };
  }
}
