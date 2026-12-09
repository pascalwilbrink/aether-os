import { isFinal, summarize, type ResultFacts } from './summary.js';

const result = (facts: Partial<ResultFacts>): ResultFacts => ({
  status: 'succeeded',
  rounds: 1,
  firstRoundPassed: true,
  judgeScore: null,
  ...facts,
});

describe('summarize', () => {
  it('has nothing to rate without results', () => {
    expect(summarize([])).toEqual({
      results: 0,
      succeeded: 0,
      failed: 0,
      cancelled: 0,
      rejected: 0,
      awaitingReview: 0,
      passRate: null,
      firstRoundPassRate: null,
      meanRounds: null,
      meanJudgeScore: null,
    });
  });

  it('counts and rates what can be measured', () => {
    const summary = summarize([
      result({ judgeScore: 0.9 }),
      result({ status: 'awaiting_review', rounds: 2, firstRoundPassed: false }),
      result({
        status: 'failed',
        rounds: 3,
        firstRoundPassed: false,
        judgeScore: 0.3,
      }),
      result({ status: 'rejected', rounds: 0, firstRoundPassed: null }),
      result({ status: 'running', rounds: 0, firstRoundPassed: null }),
    ]);
    expect(summary).toEqual({
      results: 5,
      succeeded: 1,
      failed: 1,
      cancelled: 0,
      rejected: 1,
      awaitingReview: 1,
      passRate: 0.4,
      firstRoundPassRate: 1 / 3,
      meanRounds: 2,
      meanJudgeScore: 0.6,
    });
  });

  it('knows which statuses are final', () => {
    expect(isFinal('pending')).toBe(false);
    expect(isFinal('running')).toBe(false);
    for (const status of [
      'succeeded',
      'failed',
      'cancelled',
      'rejected',
      'awaiting_review',
    ] as const) {
      expect(isFinal(status)).toBe(true);
    }
  });
});
