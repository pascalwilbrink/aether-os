import { createZodDto, zGetEvaluatorVersionPath } from '@kriterion/core';

/** `:organizationId`, `:evaluatorId` and `:versionId` (UUIDs). */
export class EvaluatorVersionParams extends createZodDto(
  zGetEvaluatorVersionPath,
) {}
