import { describe, expect, it } from 'vitest';

import {
  pairCases,
  signTest,
  t95,
  verdicts,
  type PairedResult,
} from './paired.js';

let ordinal = 0;
const result = (
  caseKey: string,
  status: PairedResult['status'],
  facts: Partial<PairedResult> = {},
): PairedResult => ({
  caseKey,
  ordinal: ++ordinal,
  status,
  rounds: status === 'succeeded' || status === 'failed' ? 1 : 0,
  firstRoundPassed:
    status === 'succeeded' ? true : status === 'failed' ? false : null,
  judgeScore: null,
  ...facts,
});

describe('signTest', () => {
  it('gives the exact two-sided binomial tail', () => {
    expect(signTest(0, 0)).toBe(1);
    expect(signTest(6, 0)).toBeCloseTo(2 / 64, 10); // 0.03125
    expect(signTest(5, 0)).toBeCloseTo(2 / 32, 10); // 0.0625: not below 5%
    expect(signTest(8, 2)).toBeCloseTo((2 * (1 + 10 + 45)) / 1024, 10); // 0.109
    expect(signTest(3, 3)).toBe(1);
    expect(signTest(15, 5)).toBeCloseTo(0.04139, 4);
  });
});

describe('t95', () => {
  it('reads the table and falls back to the normal', () => {
    expect(t95(1)).toBe(12.706);
    expect(t95(9)).toBe(2.262);
    expect(t95(30)).toBe(2.042);
    expect(t95(500)).toBe(1.96);
  });
});

describe('pairCases', () => {
  it('pairs cases in the suite order and leaves rejected and cancelled out', () => {
    const baseline = [
      result('b', 'succeeded'),
      result('a', 'failed'),
      result('a', 'rejected'),
    ];
    const candidate = [
      result('b', 'failed'),
      result('a', 'succeeded'),
      result('a', 'cancelled'),
      result('c', 'running'),
    ];
    const cases = pairCases(baseline, candidate);
    expect(cases.map((each) => each.caseKey)).toEqual(['b', 'a', 'c']);
    expect(cases[0].passWinner).toBe('baseline');
    expect(cases[1]).toMatchObject({
      baseline: { results: 2, finished: 1, passed: 0 },
      candidate: { results: 2, finished: 1, passed: 1 },
      passWinner: 'candidate',
    });
    expect(cases[2].passWinner).toBeNull();
  });
});

describe('verdicts', () => {
  const both = (
    keys: string[],
    baseline: PairedResult['status'],
    candidate: PairedResult['status'],
  ) => ({
    baseline: keys.map((key) => result(key, baseline)),
    candidate: keys.map((key) => result(key, candidate)),
  });

  it('calls a candidate better when it wins every one of 6 cases', () => {
    const { baseline, candidate } = both(
      ['1', '2', '3', '4', '5', '6'],
      'failed',
      'succeeded',
    );
    const v = verdicts(pairCases(baseline, candidate));
    expect(v.cases).toBe(6);
    expect(v.passRate).toMatchObject({
      verdict: 'better',
      candidateWins: 6,
      baselineWins: 0,
      baseline: 0,
      candidate: 1,
    });
    expect(v.firstRoundPassRate.verdict).toBe('better');
  });

  it('says too few under 6 cases, and no clear difference on ties', () => {
    const few = both(['1', '2', '3', '4', '5'], 'failed', 'succeeded');
    expect(
      verdicts(pairCases(few.baseline, few.candidate)).passRate.verdict,
    ).toBe('too_few');
    const same = both(
      ['1', '2', '3', '4', '5', '6', '7'],
      'succeeded',
      'succeeded',
    );
    const v = verdicts(pairCases(same.baseline, same.candidate));
    expect(v.passRate).toMatchObject({
      verdict: 'no_clear_difference',
      ties: 7,
      pValue: 1,
    });
  });

  it('calls a candidate worse that loses on most cases', () => {
    const keys = Array.from({ length: 20 }, (_, i) => `${i}`);
    const baseline = keys.map((key) => result(key, 'succeeded'));
    const candidate = keys.map((key, i) =>
      result(key, i < 15 ? 'failed' : 'succeeded'),
    );
    expect(verdicts(pairCases(baseline, candidate)).passRate).toMatchObject({
      verdict: 'worse',
      baselineWins: 15,
      ties: 5,
    });
  });

  it('compares means with a paired interval, fewer rounds being better', () => {
    const keys = ['1', '2', '3', '4', '5', '6'];
    const baseline = keys.map((key, i) =>
      result(key, 'succeeded', { rounds: 3 + (i % 2), judgeScore: 0.5 }),
    );
    const candidate = keys.map((key, i) =>
      result(key, 'succeeded', {
        rounds: 1 + (i % 2),
        judgeScore: 0.5 + i / 100,
      }),
    );
    const v = verdicts(pairCases(baseline, candidate));
    expect(v.meanRounds).toMatchObject({ verdict: 'better', difference: -2 });
    expect(v.meanRounds.low).toBe(-2);
    // Judge scores up by 0 to 0.05 (mean 0.025): the interval, 0.005 to
    // 0.045, excludes 0.
    expect(v.meanJudgeScore.cases).toBe(6);
    expect(v.meanJudgeScore.difference).toBeCloseTo(0.025, 10);
    expect(v.meanJudgeScore.verdict).toBe('better');
  });
});
