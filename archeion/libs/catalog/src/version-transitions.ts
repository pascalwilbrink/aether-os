import type { ApiTypes } from '@archeion/core';

export type VersionStatus = ApiTypes.VersionStatus;
export type VersionAction = 'publish' | 'deprecate';

/**
 * A version's lifecycle: draft → published → deprecated. Repeating the
 * state it's in is a no-op (the same status back); anything else is an
 * invalid transition (null).
 */
const TRANSITIONS: Record<
  VersionAction,
  Partial<Record<VersionStatus, VersionStatus>>
> = {
  publish: { draft: 'published', published: 'published' },
  deprecate: { published: 'deprecated', deprecated: 'deprecated' },
};

export function nextVersionStatus(
  current: VersionStatus,
  action: VersionAction,
): VersionStatus | null {
  return TRANSITIONS[action][current] ?? null;
}
