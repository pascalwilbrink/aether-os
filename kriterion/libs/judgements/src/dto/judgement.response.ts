import { createZodDto, zJudgementResponse } from '@kriterion/core';

/** A judgement as kept. */
export class JudgementResponse extends createZodDto(zJudgementResponse) {}
