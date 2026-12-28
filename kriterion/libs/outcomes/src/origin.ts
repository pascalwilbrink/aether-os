import type { ApiTypes } from '@kriterion/core';

/** The `sub`s of the services that create tasks for themselves. */
export const KRITERION_SUB = 'kriterion';
export const KAIROS_SUB = 'kairos';

/**
 * How a task came to be, from `task.created`: a subtask (a plan's entry,
 * a council's delegation), Kriterion's own evaluation, Kairos's
 * automations and workflows, or else a person (or a third party's
 * service account through the API).
 */
export function originOf(created: {
  parentTaskId: string | null;
  requestedBy: string;
}): ApiTypes.OutcomeOrigin {
  if (created.parentTaskId) return 'subtask';
  if (created.requestedBy === KRITERION_SUB) return 'evaluation';
  if (created.requestedBy === KAIROS_SUB) return 'automation';
  return 'person';
}

/** People's decisions on a task's drafts, as one review. */
export function reviewOf(counts: {
  approvals: number;
  rejections: number;
  changesRequested: number;
}): ApiTypes.AgentOutcome['review'] {
  if (counts.rejections > 0) return 'rejected';
  if (counts.approvals > 0) {
    return counts.changesRequested > 0 ? 'approved_after_changes' : 'approved';
  }
  return 'none';
}

/** A pull request's state, as the outcome's delivery. */
export function deliveryOf(
  state: 'open' | 'merged' | 'closed',
): ApiTypes.AgentOutcome['delivery'] {
  switch (state) {
    case 'open':
      return 'pull_request_open';
    case 'merged':
      return 'merged';
    case 'closed':
      return 'closed_unmerged';
  }
}
