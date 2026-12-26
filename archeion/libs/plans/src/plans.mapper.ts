import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@archeion/core';

import type { ProvisioningPlanEntity } from './provisioning-plan.entity.js';

@Injectable()
export class PlansMapper {
  toResponse(
    entity: ProvisioningPlanEntity,
  ): ApiTypes.ProvisioningPlanResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      source: {
        kind: entity.sourceKind,
        name: entity.sourceName,
        displayName: entity.sourceDisplayName,
        versionId: entity.sourceVersionId,
        version: entity.sourceVersion,
      },
      parameters: entity.parameters,
      composition: entity.composition,
      steps: entity.steps,
      files: entity.files,
      inputsSha256: entity.inputsSha256,
      outputSha256: entity.outputSha256,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
    };
  }
}
