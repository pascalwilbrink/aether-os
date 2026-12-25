import { describe, expect, it } from 'vitest';

import { type ArmRun, decide, rates } from './decide.ts';

/** Results for cases `vocabulary.1..n` and `control.1..m`, passing the given number per repetition. */
const run = (
  arm: ArmRun['arm'],
  passing: { vocabulary: number[]; control: number[] },
  costUsd: number | null = null,
): ArmRun => ({
  arm,
  costUsd,
  results: passing.vocabulary.flatMap((passes, index) => [
    ...Array.from({ length: 10 }, (_, n) => ({
      caseKey: `vocabulary.${n + 1}`,
      repetition: index + 1,
      status: n < passes ? 'succeeded' : 'failed',
    })),
    ...Array.from({ length: 10 }, (_, n) => ({
      caseKey: `control.${n + 1}`,
      repetition: index + 1,
      status: n < passing.control[index]! ? 'awaiting_review' : 'rejected',
    })),
  ]),
});

const isVocabularyCase = (key: string) => key.startsWith('vocabulary.');

describe('the vocabulary experiment', () => {
  it('rates per repetition with their spread', () => {
    const r = rates(
      run('none', { vocabulary: [4, 6], control: [9, 9] }).results.filter((x) =>
        isVocabularyCase(x.caseKey),
      ),
    );
    expect(r.rate).toBe(0.5);
    expect(r.perRepetition).toEqual([0.4, 0.6]);
    expect(r.spread).toBeCloseTo(0.1414, 3);
  });

  it('keeps an arm whose lift clears the spread, and recommends the cheapest', () => {
    const decision = decide(
      [
        run('none', { vocabulary: [4, 4, 5], control: [9, 9, 9] }, 1),
        run('tools', { vocabulary: [8, 8, 9], control: [9, 9, 9] }, 1.2),
        run('brief', { vocabulary: [8, 9, 9], control: [9, 9, 9] }, 1.1),
        run('glossary', { vocabulary: [9, 8, 9], control: [9, 9, 9] }, 3),
      ],
      { isVocabularyCase },
    );
    expect(decision.arms.map((a) => [a.arm, a.kept])).toEqual([
      ['none', true],
      ['tools', true],
      ['brief', true],
      ['glossary', false],
    ]);
    expect(decision.arms[3]!.why).toMatch(/isn't worth its tokens/);
    expect(decision.recommended).toBe('brief');
  });

  it('drops an arm within the noise or hurting the control cases', () => {
    const decision = decide(
      [
        run('none', { vocabulary: [4, 6, 5], control: [9, 9, 9] }),
        run('tools', { vocabulary: [5, 6, 6], control: [9, 9, 9] }),
        run('brief', { vocabulary: [9, 9, 9], control: [5, 5, 6] }),
      ],
      { isVocabularyCase },
    );
    expect(decision.arms.find((a) => a.arm === 'tools')!.why).toMatch(
      /doesn't clear/,
    );
    expect(decision.arms.find((a) => a.arm === 'brief')!.why).toMatch(
      /control cases worse/,
    );
    expect(decision.recommended).toBe('none');
  });

  it('needs the baseline and vocabulary cases', () => {
    expect(() =>
      decide([run('tools', { vocabulary: [1], control: [1] })], {
        isVocabularyCase,
      }),
    ).toThrow(/baseline/);
    expect(() =>
      decide([run('none', { vocabulary: [1], control: [1] })], {
        isVocabularyCase: () => false,
      }),
    ).toThrow(/no vocabulary cases/);
  });
});
