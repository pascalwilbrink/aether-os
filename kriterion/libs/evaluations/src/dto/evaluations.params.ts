import { createZodDto, zListEvaluationsPath } from '@kriterion/core';

/** `:organizationId` and `:projectId` (UUIDs). */
export class EvaluationsParams extends createZodDto(zListEvaluationsPath) {}
