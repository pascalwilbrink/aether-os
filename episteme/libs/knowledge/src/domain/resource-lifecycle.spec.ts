import {
  nextResourceStatus,
  nextReviewDue,
  RESOURCE_ACTIONS,
  RESOURCE_STATUSES,
  type ResourceStatus,
} from './resource-lifecycle.js';

const ALLOWED: Record<string, ResourceStatus> = {
  'draft:publish': 'active',
  'draft:archive': 'archived',
  'active:publish': 'active',
  'active:archive': 'archived',
  'active:review_due': 'under_review',
  'active:confirm_review': 'active',
  'active:expire': 'expired',
  'active:supersede': 'superseded',
  'under_review:publish': 'active',
  'under_review:archive': 'archived',
  'under_review:confirm_review': 'active',
  'under_review:expire': 'expired',
  'under_review:supersede': 'superseded',
  'expired:publish': 'active',
  'expired:archive': 'archived',
  'expired:supersede': 'superseded',
  'superseded:archive': 'archived',
};

describe('resource lifecycle', () => {
  for (const status of RESOURCE_STATUSES) {
    for (const action of RESOURCE_ACTIONS) {
      const key = `${status}:${action}`;
      it(`${key} → ${ALLOWED[key] ?? 'refused'}`, () => {
        expect(nextResourceStatus(status, action)).toBe(ALLOWED[key] ?? null);
      });
    }
  }
});

describe('nextReviewDue', () => {
  it('is the interval after the date, or null without one', () => {
    const from = new Date('2026-01-31T10:00:00.000Z');
    expect(nextReviewDue(from, 30)?.toISOString()).toBe(
      '2026-03-02T10:00:00.000Z',
    );
    expect(nextReviewDue(from, null)).toBeNull();
  });
});
