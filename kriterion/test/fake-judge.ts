import type { Judge, JudgeAnswer, JudgeCall } from '@kriterion/judgements';

/**
 * The judge without Pylon: answers `answer` (a score of 0.8 by default),
 * or throws `failure`, and records every call.
 */
export class FakeJudge implements Judge {
  readonly calls: JudgeCall[] = [];
  answer: JudgeAnswer = {
    score: 0.8,
    reasoning: 'It explains the root cause.',
    usage: { inputTokens: 120, outputTokens: 40 },
  };
  failure: Error | null = null;

  judge(call: JudgeCall): Promise<JudgeAnswer> {
    this.calls.push(call);
    if (this.failure) {
      return Promise.reject(this.failure);
    }
    return Promise.resolve(this.answer);
  }
}
