import {
  dueOccurrence,
  nextFireAt,
  scheduleEventId,
  scheduleFieldsOf,
  scheduleProblems,
  type StoredScheduleTrigger,
} from './schedules.js';
import { actionProblems, storedTrigger, triggerProblems } from './triggers.js';

const NOW = new Date('2026-12-09T10:00:00Z');

const schedule = (
  overrides: Partial<StoredScheduleTrigger> = {},
): StoredScheduleTrigger => ({
  type: 'schedule',
  cron: '0 9 * * 1-5',
  timezone: 'Europe/Amsterdam',
  repositoryLinkId: null,
  ...overrides,
});

describe('schedules', () => {
  describe('scheduleProblems', () => {
    it('accepts five fields, nicknames and every 5 minutes', () => {
      expect(scheduleProblems(schedule(), NOW)).toEqual([]);
      expect(scheduleProblems(schedule({ cron: '@daily' }), NOW)).toEqual([]);
      expect(scheduleProblems(schedule({ cron: '*/5 * * * *' }), NOW)).toEqual(
        [],
      );
    });

    it('refuses seconds, nonsense and an unknown time zone', () => {
      expect(scheduleProblems(schedule({ cron: '0 0 9 * * *' }), NOW)).toEqual([
        { pointer: '/trigger/cron', detail: expect.any(String) },
      ]);
      expect(scheduleProblems(schedule({ cron: 'every day' }), NOW)).toEqual([
        { pointer: '/trigger/cron', detail: expect.any(String) },
      ]);
      expect(
        scheduleProblems(schedule({ timezone: 'Mars/Olympus' }), NOW),
      ).toEqual([{ pointer: '/trigger/timezone', detail: expect.any(String) }]);
    });

    it('refuses more often than every 5 minutes, anywhere in the hour', () => {
      for (const cron of ['* * * * *', '*/4 * * * *', '0,3 * * * *']) {
        expect(scheduleProblems(schedule({ cron }), NOW)).toEqual([
          {
            pointer: '/trigger/cron',
            detail: 'It fires more often than every 5 minutes.',
          },
        ]);
      }
    });

    it('refuses a schedule that never fires', () => {
      expect(scheduleProblems(schedule({ cron: '0 0 30 2 *' }), NOW)).toEqual([
        { pointer: '/trigger/cron', detail: expect.any(String) },
      ]);
    });
  });

  it('reads the expression in its time zone, across a DST change', () => {
    // 9:00 in Amsterdam is 8:00 UTC in winter.
    expect(nextFireAt(schedule(), NOW)?.toISOString()).toBe(
      '2026-12-10T08:00:00.000Z',
    );
    // …and 7:00 UTC in summer.
    expect(
      nextFireAt(
        schedule({ cron: '0 9 * * *' }),
        new Date('2027-03-27T12:00:00Z'),
      )?.toISOString(),
    ).toBe('2027-03-28T07:00:00.000Z');
    expect(nextFireAt(schedule({ timezone: 'UTC' }), NOW)?.toISOString()).toBe(
      '2026-12-10T09:00:00.000Z',
    );
  });

  describe('dueOccurrence', () => {
    it('fires for the time it waited for, and the next after now', () => {
      const due = new Date('2026-12-09T08:00:00Z');
      expect(dueOccurrence(schedule(), due, NOW)).toEqual({
        scheduledFor: due,
        missed: 0,
        next: new Date('2026-12-10T08:00:00Z'),
      });
    });

    it('fires once for the latest time when several were missed', () => {
      // Due on Friday; Kairos comes back on Wednesday at 10:00.
      expect(
        dueOccurrence(schedule(), new Date('2026-12-04T08:00:00Z'), NOW),
      ).toEqual({
        scheduledFor: new Date('2026-12-09T08:00:00Z'),
        missed: 3, // Monday, Tuesday and Wednesday came after Friday.
        next: new Date('2026-12-10T08:00:00Z'),
      });
    });

    it('fires for a time that is exactly now', () => {
      const at = new Date('2026-12-09T08:00:00Z');
      expect(dueOccurrence(schedule(), at, at)).toMatchObject({
        scheduledFor: at,
        missed: 0,
        next: new Date('2026-12-10T08:00:00Z'),
      });
    });
  });

  it("fills in the time, and the date in the schedule's time zone", () => {
    const late = new Date('2026-12-09T23:30:00Z');
    expect(scheduleFieldsOf(schedule(), late)).toEqual({
      'schedule.time': '2026-12-09T23:30:00.000Z',
      'schedule.date': '2026-12-10',
    });
    expect(scheduleFieldsOf(schedule({ timezone: 'UTC' }), late)).toEqual({
      'schedule.time': '2026-12-09T23:30:00.000Z',
      'schedule.date': '2026-12-09',
    });
  });

  it('derives one event ID per automation and time', () => {
    const automation = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';
    const id = scheduleEventId(automation, NOW);
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(scheduleEventId(automation, new Date(NOW))).toBe(id);
    expect(
      scheduleEventId(automation, new Date('2026-12-10T10:00:00Z')),
    ).not.toBe(id);
    expect(
      scheduleEventId('0193a1b2-c3d4-7e5f-8a9b-0000000000a2', NOW),
    ).not.toBe(id);
  });

  describe('as a trigger', () => {
    const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';

    it('fills in its defaults', () => {
      expect(storedTrigger({ type: 'schedule', cron: ' @daily ' })).toEqual({
        type: 'schedule',
        cron: '@daily',
        timezone: 'UTC',
        repositoryLinkId: null,
      });
    });

    it("reports the trigger's problems under /trigger", () => {
      expect(
        triggerProblems({ type: 'schedule', cron: '* * * * *' }, NOW),
      ).toEqual([{ pointer: '/trigger/cron', detail: expect.any(String) }]);
      expect(
        triggerProblems(
          { type: 'github.issue', event: 'github.issue.opened' },
          NOW,
        ),
      ).toEqual([]);
    });

    it('needs a task or a template using only the schedule fields', () => {
      const trigger = { type: 'schedule' as const, cron: '@daily' };
      expect(
        actionProblems(trigger, { serviceAccountId: SERVICE_ACCOUNT }),
      ).toEqual([
        {
          pointer: '/action',
          detail: 'Give exactly one of task, template, plan and workflow.',
        },
      ]);
      expect(
        actionProblems(trigger, {
          serviceAccountId: SERVICE_ACCOUNT,
          task: {
            agentId: SERVICE_ACCOUNT,
            title: 'Report for {{schedule.date}}',
            instructions: 'Due at {{schedule.time}} for {{issue.number}}.',
          },
          concurrency: { key: '{{schedule.date}}', policy: 'skip' },
        }),
      ).toEqual([
        {
          pointer: '/action/task/instructions',
          detail: expect.stringContaining('{{issue.number}}'),
        },
      ]);
    });
  });
});
