import type { ApiTypes } from '@kriterion/core';

export type EvaluatorVersionStatus = ApiTypes.EvaluatorVersionStatus;
export type EvaluatorVersionAction = 'publish' | 'deprecate';

/**
 * A version's lifecycle: draft → published → deprecated. Repeating the
 * state it's in is a no-op (the same status back); anything else not in the
 * table is an invalid transition (null).
 */
const TRANSITIONS: Record<
  EvaluatorVersionAction,
  Partial<Record<EvaluatorVersionStatus, EvaluatorVersionStatus>>
> = {
  publish: { draft: 'published', published: 'published' },
  deprecate: { published: 'deprecated', deprecated: 'deprecated' },
};

export function nextEvaluatorVersionStatus(
  current: EvaluatorVersionStatus,
  action: EvaluatorVersionAction,
): EvaluatorVersionStatus | null {
  return TRANSITIONS[action][current] ?? null;
}
