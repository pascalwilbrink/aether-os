import { createZodDto, zCreateJudgementPath } from '@kriterion/core';

/** `:organizationId` and `:projectId` (UUIDs). */
export class JudgementsParams extends createZodDto(zCreateJudgementPath) {}
