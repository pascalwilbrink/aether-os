import {
  nextEvaluatorVersionStatus,
  type EvaluatorVersionAction,
  type EvaluatorVersionStatus,
} from './evaluator-transitions.js';

const STATUSES: EvaluatorVersionStatus[] = ['draft', 'published', 'deprecated'];

describe('nextEvaluatorVersionStatus', () => {
  const expected: Record<
    EvaluatorVersionAction,
    Record<EvaluatorVersionStatus, EvaluatorVersionStatus | null>
  > = {
    publish: { draft: 'published', published: 'published', deprecated: null },
    deprecate: {
      draft: null,
      published: 'deprecated',
      deprecated: 'deprecated',
    },
  };

  for (const action of ['publish', 'deprecate'] as const) {
    for (const status of STATUSES) {
      it(`${action} from ${status} → ${expected[action][status]}`, () => {
        expect(nextEvaluatorVersionStatus(status, action)).toBe(
          expected[action][status],
        );
      });
    }
  }
});
