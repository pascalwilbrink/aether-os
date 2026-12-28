import { settle, splitUsd } from './candidate-evaluation.js';

const verdicts = (passRate: 'better' | 'worse' | 'no_clear_difference') => ({
  cases: 10,
  passRate,
  firstRoundPassRate: 'no_clear_difference' as const,
  meanJudgeScore: 'too_few' as const,
  meanRounds: 'no_clear_difference' as const,
});

describe('settle', () => {
  it('meets no_regression with nothing worse, improvement only when the target is better', () => {
    const same = [
      {
        role: 'target' as const,
        status: 'completed' as const,
        verdicts: verdicts('no_clear_difference'),
      },
    ];
    expect(settle(same, 'no_regression')).toEqual({
      status: 'ready',
      complete: true,
      meetsBar: true,
    });
    expect(settle(same, 'improvement')).toEqual({
      status: 'below_bar',
      complete: true,
      meetsBar: false,
    });
    const better = [
      {
        role: 'target' as const,
        status: 'completed' as const,
        verdicts: verdicts('better'),
      },
      {
        role: 'regression' as const,
        status: 'completed' as const,
        verdicts: verdicts('no_clear_difference'),
      },
    ];
    expect(settle(better, 'improvement').meetsBar).toBe(true);
  });

  it('is below the bar with a regression, and incomplete when one did not complete', () => {
    expect(
      settle(
        [
          { role: 'target', status: 'completed', verdicts: verdicts('better') },
          {
            role: 'regression',
            status: 'completed',
            verdicts: verdicts('worse'),
          },
        ],
        'no_regression',
      ).status,
    ).toBe('below_bar');
    expect(
      settle(
        [
          { role: 'target', status: 'completed', verdicts: verdicts('better') },
          { role: 'regression', status: 'cancelled', verdicts: null },
        ],
        'no_regression',
      ),
    ).toEqual({ status: 'ready', complete: false, meetsBar: null });
  });
});

describe('splitUsd', () => {
  it('splits to the millionth, rounding down', () => {
    expect(splitUsd('10', 2)).toBe('5');
    expect(splitUsd('1', 3)).toBe('0.333333');
    expect(splitUsd('2.5', 2)).toBe('1.25');
    expect(splitUsd(null, 2)).toBeNull();
  });
});
