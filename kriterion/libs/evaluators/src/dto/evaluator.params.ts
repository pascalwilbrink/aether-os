import { createZodDto, zGetEvaluatorPath } from '@kriterion/core';

/** `:organizationId` and `:evaluatorId` (UUIDs). */
export class EvaluatorParams extends createZodDto(zGetEvaluatorPath) {}
