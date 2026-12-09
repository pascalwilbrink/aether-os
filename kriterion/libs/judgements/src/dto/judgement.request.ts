import { createZodDto, zJudgementRequest } from '@kriterion/core';

/** What to judge, with which evaluator version. */
export class JudgementRequest extends createZodDto(zJudgementRequest) {}
