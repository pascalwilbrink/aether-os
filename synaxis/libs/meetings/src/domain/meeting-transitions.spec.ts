import { describe, expect, it } from 'vitest';

import {
  isClosed,
  nextStatus,
  type MeetingAction,
  type MeetingStatus,
} from './meeting-transitions.js';

const statuses: MeetingStatus[] = ['scheduled', 'live', 'ended', 'cancelled'];
const actions: MeetingAction[] = ['start', 'end', 'cancel'];

const allowed: Record<string, MeetingStatus> = {
  'scheduled start': 'live',
  'scheduled cancel': 'cancelled',
  'live end': 'ended',
};

describe('meeting transitions', () => {
  for (const status of statuses) {
    for (const action of actions) {
      const expected = allowed[`${status} ${action}`] ?? null;
      it(`${action} from ${status} → ${expected ?? 'refused'}`, () => {
        expect(nextStatus(status, action)).toBe(expected);
      });
    }
  }

  it('closes ended and cancelled meetings', () => {
    expect(statuses.filter(isClosed)).toEqual(['ended', 'cancelled']);
  });
});
