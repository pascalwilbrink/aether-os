/**
 * A resource's lifecycle (episteme/CLAUDE.md, Lifecycle): pure.
 *
 * - `publish` makes it (again) authoritative, and counts as a review.
 * - `review_due`: its scheduled review came due (the poller): still
 *   authoritative, flagged `under_review`.
 * - `confirm_review`: a person confirms its published version.
 * - `expire`: its `expiresAt` passed (the poller): no longer authoritative
 *   until a version is published again.
 * - `supersede`: another resource replaces it; only archiving follows.
 * - `archive` withdraws it for good.
 */
export type ResourceStatus =
  'draft' | 'active' | 'under_review' | 'expired' | 'superseded' | 'archived';

export type ResourceAction =
  | 'publish'
  | 'archive'
  | 'review_due'
  | 'confirm_review'
  | 'expire'
  | 'supersede';

export const RESOURCE_STATUSES: readonly ResourceStatus[] = [
  'draft',
  'active',
  'under_review',
  'expired',
  'superseded',
  'archived',
];

export const RESOURCE_ACTIONS: readonly ResourceAction[] = [
  'publish',
  'archive',
  'review_due',
  'confirm_review',
  'expire',
  'supersede',
];

/** The statuses in which a resource's published version is authoritative. */
export const AUTHORITATIVE: readonly ResourceStatus[] = [
  'active',
  'under_review',
];

const TRANSITIONS: Readonly<
  Record<ResourceStatus, Partial<Record<ResourceAction, ResourceStatus>>>
> = {
  draft: { publish: 'active', archive: 'archived' },
  active: {
    publish: 'active',
    archive: 'archived',
    review_due: 'under_review',
    confirm_review: 'active',
    expire: 'expired',
    supersede: 'superseded',
  },
  under_review: {
    publish: 'active',
    archive: 'archived',
    confirm_review: 'active',
    expire: 'expired',
    supersede: 'superseded',
  },
  expired: { publish: 'active', archive: 'archived', supersede: 'superseded' },
  superseded: { archive: 'archived' },
  archived: {},
};

/** The status after the action, or null when the status doesn't allow it. */
export function nextResourceStatus(
  status: ResourceStatus,
  action: ResourceAction,
): ResourceStatus | null {
  return TRANSITIONS[status][action] ?? null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When the next review is due, `intervalDays` after `from`; null without a schedule. */
export function nextReviewDue(
  from: Date | null,
  intervalDays: number | null,
): Date | null {
  return from && intervalDays
    ? new Date(from.getTime() + intervalDays * DAY_MS)
    : null;
}
