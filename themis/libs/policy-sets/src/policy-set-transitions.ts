import type { ApiTypes } from '@themis/core';

export type PolicySetVersionStatus = ApiTypes.PolicySetVersionStatus;
export type PolicySetVersionAction = 'publish' | 'deprecate';

/**
 * A version's lifecycle: draft → published → deprecated. Repeating the
 * state it's in is a no-op (the same status back); anything else not in the
 * table is an invalid transition (null).
 */
const TRANSITIONS: Record<
  PolicySetVersionAction,
  Partial<Record<PolicySetVersionStatus, PolicySetVersionStatus>>
> = {
  publish: { draft: 'published', published: 'published' },
  deprecate: { published: 'deprecated', deprecated: 'deprecated' },
};

export function nextPolicySetVersionStatus(
  current: PolicySetVersionStatus,
  action: PolicySetVersionAction,
): PolicySetVersionStatus | null {
  return TRANSITIONS[action][current] ?? null;
}
