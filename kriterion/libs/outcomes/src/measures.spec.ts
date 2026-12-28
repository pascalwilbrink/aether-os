import { describe, expect, it } from 'vitest';

import {
  EMPTY_ROW,
  measuresOf,
  perSuccess,
  rate,
  verdict,
} from './measures.js';

describe('rate', () => {
  it('has no value or interval without anything to count', () => {
    expect(rate(0, 0)).toEqual({
      hits: 0,
      count: 0,
      value: null,
      low: null,
      high: null,
    });
  });

  // Known values: Wilson's interval at 95% (e.g. Newcombe 1998, method 3).
  it.each([
    [81, 263, 0.308, 0.2553, 0.3662],
    [15, 148, 0.1014, 0.0624, 0.1605],
    [0, 20, 0, 0, 0.1611],
    [20, 20, 1, 0.8389, 1],
    [1, 2, 0.5, 0.0945, 0.9055],
  ])('%i of %i is %f within [%f, %f]', (hits, count, value, low, high) => {
    const result = rate(hits, count);
    expect(result.value).toBeCloseTo(value, 4);
    expect(result.low).toBeCloseTo(low, 4);
    expect(result.high).toBeCloseTo(high, 4);
  });

  it('stays within 0 and 1', () => {
    for (const [hits, count] of [
      [0, 1],
      [1, 1],
      [3, 1000],
    ] as const) {
      const { low, high } = rate(hits, count);
      expect(low).toBeGreaterThanOrEqual(0);
      expect(high).toBeLessThanOrEqual(1);
    }
  });
});

describe('verdict', () => {
  it('is too few to tell below 20 on either side', () => {
    expect(verdict(rate(19, 19), rate(0, 100))).toBe('too_few');
    expect(verdict(rate(100, 100), rate(0, 19))).toBe('too_few');
  });

  it('is better or worse only when the intervals do not overlap', () => {
    expect(verdict(rate(90, 100), rate(60, 100))).toBe('better');
    expect(verdict(rate(60, 100), rate(90, 100))).toBe('worse');
    expect(verdict(rate(80, 100), rate(72, 100))).toBe('no_clear_difference');
  });

  it('turns around where lower is better', () => {
    expect(verdict(rate(5, 100), rate(40, 100), true)).toBe('better');
    expect(verdict(rate(40, 100), rate(5, 100), true)).toBe('worse');
  });
});

describe('measuresOf', () => {
  it('reads counts SQL gives as strings', () => {
    const measures = measuresOf(
      {
        ...EMPTY_ROW,
        outcomes: '30',
        succeeded: '24',
        failed: '6',
        success_hits: '24',
        success_count: '30',
        mean_rounds: '1.5',
      },
      [{ reason: 'timeout', count: 6 }],
    );
    expect(measures.outcomes).toBe(30);
    expect(measures.successRate).toMatchObject({
      hits: 24,
      count: 30,
      value: 0.8,
    });
    expect(measures.meanVerificationRounds).toBe(1.5);
    expect(measures.meanJudgeScore).toBeNull();
    expect(measures.ratedGood.count).toBe(0);
    expect(measures.failuresByReason).toEqual([
      { reason: 'timeout', count: 6 },
    ]);
  });
});

describe('perSuccess', () => {
  it('divides a total among the successes, to the millionth of a dollar', () => {
    expect(perSuccess('1.000000', 3)).toBe('0.333333');
    expect(perSuccess('2.000000', 3)).toBe('0.666667');
    expect(perSuccess('12.5', 2)).toBe('6.250000');
    expect(perSuccess('0.000001', 4)).toBe('0.000000');
  });

  it('has none without a total or a success', () => {
    expect(perSuccess(null, 3)).toBeNull();
    expect(perSuccess('1.000000', 0)).toBeNull();
  });
});
