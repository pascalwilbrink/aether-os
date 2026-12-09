import { createZodDto, zGetJudgementPath } from '@kriterion/core';

/** `:organizationId`, `:projectId` and `:judgementId` (UUIDs). */
export class JudgementParams extends createZodDto(zGetJudgementPath) {}
