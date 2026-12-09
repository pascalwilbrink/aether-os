import { createHash } from 'node:crypto';

import { Cron } from 'croner';

import type { ApiTypes } from '@kairos/core';

/** A schedule trigger as stored: every optional field filled in. */
export type StoredScheduleTrigger = Required<ApiTypes.ScheduleTrigger>;

/** The fields `{{…}}` can name in a scheduled automation's task. */
export const SCHEDULE_FIELDS = ['schedule.time', 'schedule.date'] as const;

/** A schedule fires at most this often (docs/automations.md, Schedules). */
export const MIN_SCHEDULE_INTERVAL_MS = 5 * 60_000;

/** Occurrences looked at to find the shortest gap of a schedule. */
const GAPS_CHECKED = 100;

/** Missed occurrences counted at most (Kairos down for a long time). */
const MISSED_COUNTED = 10_000;

function cronOf(trigger: StoredScheduleTrigger): Cron {
  return new Cron(trigger.cron, {
    timezone: trigger.timezone,
    mode: '5-part',
    paused: true,
  });
}

export function isTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Problems with a schedule trigger, as JSON Pointers under `/trigger`: an
 * expression croner can't read as five fields, an unknown time zone, one
 * that never fires, or fires more often than every 5 minutes.
 */
export function scheduleProblems(
  trigger: StoredScheduleTrigger,
  now: Date,
): { pointer: string; detail: string }[] {
  if (!isTimezone(trigger.timezone)) {
    return [
      {
        pointer: '/trigger/timezone',
        detail: `Unknown time zone ${trigger.timezone}; use an IANA name such as Europe/Amsterdam.`,
      },
    ];
  }
  let runs: Date[];
  try {
    runs = cronOf(trigger).nextRuns(GAPS_CHECKED, now);
  } catch (error) {
    return [
      {
        pointer: '/trigger/cron',
        detail: `Not a five-field cron expression: ${(error as Error).message}`,
      },
    ];
  }
  if (runs.length === 0) {
    return [{ pointer: '/trigger/cron', detail: 'It never fires.' }];
  }
  for (let index = 1; index < runs.length; index += 1) {
    if (
      runs[index].getTime() - runs[index - 1].getTime() <
      MIN_SCHEDULE_INTERVAL_MS
    ) {
      return [
        {
          pointer: '/trigger/cron',
          detail: 'It fires more often than every 5 minutes.',
        },
      ];
    }
  }
  return [];
}

/** When the schedule fires next after `after`, or null for never again. */
export function nextFireAt(
  trigger: StoredScheduleTrigger,
  after: Date,
): Date | null {
  return cronOf(trigger).nextRun(after);
}

/**
 * The time a due schedule fires for: the latest of its times up to `now`
 * (from `due`, the one it was waiting for), how many earlier ones it skips,
 * and when it fires next.
 */
export function dueOccurrence(
  trigger: StoredScheduleTrigger,
  due: Date,
  now: Date,
): { scheduledFor: Date; missed: number; next: Date | null } {
  const cron = cronOf(trigger);
  let scheduledFor = due;
  let missed = 0;
  for (let index = 0; index < MISSED_COUNTED; index += 1) {
    const following = cron.nextRun(scheduledFor);
    if (!following || following > now) break;
    scheduledFor = following;
    missed += 1;
  }
  if (missed === MISSED_COUNTED) {
    // Down for longer than we count: fire for the latest time anyway.
    scheduledFor = cron.previousRuns(1, now)[0] ?? scheduledFor;
  }
  return { scheduledFor, missed, next: cron.nextRun(now) };
}

/** The fields `{{…}}` fill in for a time it fires. */
export function scheduleFieldsOf(
  trigger: StoredScheduleTrigger,
  scheduledFor: Date,
): Record<string, string> {
  return {
    'schedule.time': scheduledFor.toISOString(),
    // en-CA writes dates as YYYY-MM-DD.
    'schedule.date': new Intl.DateTimeFormat('en-CA', {
      timeZone: trigger.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(scheduledFor),
  };
}

/**
 * The run's source event ID for a time it fires: derived from the
 * automation and the time (a UUID version 8), so the unique run per
 * automation and source event keeps one time from firing twice.
 */
export function scheduleEventId(
  automationId: string,
  scheduledFor: Date,
): string {
  const hex = createHash('sha256')
    .update(`schedule:${automationId}:${scheduledFor.toISOString()}`)
    .digest('hex')
    .slice(0, 32)
    .split('');
  hex[12] = '8';
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const id = hex.join('');
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}
