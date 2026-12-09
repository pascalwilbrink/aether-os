import type { ApiTypes } from '@kriterion/core';

import { checkCases, withPinnedJudges } from './suite-cases.js';

const EVALUATOR = '0195f2a0-0000-7000-8000-000000000001';
const VERSION = '0195f2a0-0000-7000-8000-000000000002';

const suiteCase = (
  key: string,
  checks: Record<string, unknown>[],
): ApiTypes.SuiteCase => ({
  key,
  title: key,
  description: 'Do it.',
  acceptanceCriteria: checks.map((check, index) => ({
    key: `c${index}`,
    description: 'It holds.',
    check: check as ApiTypes.SuiteCase['acceptanceCriteria'][number]['check'],
  })),
});

describe('checkCases', () => {
  it('finds the judge checks to pin', () => {
    const { problems, judgeChecks } = checkCases([
      suiteCase('a', [{ type: 'artifact', primaryKind: 'text' }]),
      suiteCase('b', [
        { type: 'command', command: 'true' },
        { type: 'judge', evaluatorId: EVALUATOR, threshold: 0.5 },
        { type: 'judge', evaluatorId: EVALUATOR, evaluatorVersionId: VERSION },
      ]),
    ]);
    expect(problems).toEqual([]);
    expect(judgeChecks).toEqual([
      {
        caseIndex: 1,
        criterionIndex: 1,
        evaluatorId: EVALUATOR,
        evaluatorVersionId: null,
      },
      {
        caseIndex: 1,
        criterionIndex: 2,
        evaluatorId: EVALUATOR,
        evaluatorVersionId: VERSION,
      },
    ]);
  });

  it('lists every problem', () => {
    const { problems, judgeChecks } = checkCases([
      suiteCase('a', [{ type: 'manual' }, { type: 'manual' }]),
      suiteCase('a', [
        { type: 'judge' },
        { type: 'judge', evaluatorId: EVALUATOR, evaluatorVersionId: 'v1' },
        { type: 'judge', evaluatorId: EVALUATOR, threshold: 2 },
      ]),
    ]);
    expect(problems).toHaveLength(6);
    expect(problems[0]).toContain('manual check');
    expect(problems).toContain('Case key a is used twice.');
    expect(judgeChecks).toEqual([]);
  });

  it("pins versions without changing the caller's cases", () => {
    const cases = [suiteCase('a', [{ type: 'judge', evaluatorId: EVALUATOR }])];
    const { judgeChecks } = checkCases(cases);
    const pinned = withPinnedJudges(
      cases,
      judgeChecks.map((check) => ({ ...check, pinned: VERSION })),
    );
    expect(pinned[0].acceptanceCriteria[0].check).toEqual({
      type: 'judge',
      evaluatorId: EVALUATOR,
      evaluatorVersionId: VERSION,
    });
    expect(cases[0].acceptanceCriteria[0].check).not.toHaveProperty(
      'evaluatorVersionId',
    );
  });
});
