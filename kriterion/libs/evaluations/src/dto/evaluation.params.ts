import { createZodDto, zGetEvaluationPath } from '@kriterion/core';

/** `:organizationId`, `:projectId` and `:evaluationId` (UUIDs). */
export class EvaluationParams extends createZodDto(zGetEvaluationPath) {}
