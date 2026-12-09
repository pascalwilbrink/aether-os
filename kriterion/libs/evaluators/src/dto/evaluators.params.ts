import { createZodDto, zListEvaluatorsPath } from '@kriterion/core';

/** `:organizationId` (a UUID). */
export class EvaluatorsParams extends createZodDto(zListEvaluatorsPath) {}
