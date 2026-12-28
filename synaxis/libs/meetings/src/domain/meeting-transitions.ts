/**
 * A meeting's lifecycle (docs/synaxis.md, The meeting): a pure table,
 * tested exhaustively. Anything it doesn't allow is refused.
 */
export type MeetingStatus = 'scheduled' | 'live' | 'ended' | 'cancelled';
export type MeetingAction = 'start' | 'end' | 'cancel';

const TRANSITIONS: Record<
  MeetingStatus,
  Partial<Record<MeetingAction, MeetingStatus>>
> = {
  scheduled: { start: 'live', cancel: 'cancelled' },
  live: { end: 'ended' },
  ended: {},
  cancelled: {},
};

/** Where the action leads from the status, or null when it isn't allowed. */
export function nextStatus(
  status: MeetingStatus,
  action: MeetingAction,
): MeetingStatus | null {
  return TRANSITIONS[status][action] ?? null;
}

/** An ended or cancelled meeting changes no more (only what follows it, later). */
export function isClosed(status: MeetingStatus): boolean {
  return status === 'ended' || status === 'cancelled';
}
