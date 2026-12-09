import type { ApiTypes } from '@kriterion/core';

/** One judge's model call: who pays for it, and what it judges. */
export interface JudgeCall {
  /** The caller's task token, passed to Pylon. */
  token: string;
  executionId: string;
  model: ApiTypes.JudgeModel;
  rubric: string;
  criterion: ApiTypes.JudgementCriterion;
  subjects: ApiTypes.JudgementSubject[];
}

export interface JudgeAnswer {
  /** From 0 to 1. */
  score: number;
  reasoning: string;
  usage: { inputTokens: number | null; outputTokens: number | null };
}

/**
 * A judge: one model call scoring the subjects against the criterion with
 * the rubric. Its failures are what Kriterion answers (`judge-failures.ts`):
 * Pylon's `402` and `403 MODEL_NOT_ALLOWED` passed on, `JUDGE_MODEL_REFUSED`,
 * `JUDGE_OUTPUT_INVALID`, `503`. A port, so tests use a fake.
 */
export abstract class Judge {
  abstract judge(call: JudgeCall): Promise<JudgeAnswer>;
}
