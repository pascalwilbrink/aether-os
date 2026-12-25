import { describe, expect, it } from 'vitest';

import { isTimeZone, nextDigestAt } from './digest-time.js';

describe('when a digest is due', () => {
  it('is the next time the hour comes round in the time zone', () => {
    const now = new Date('2026-12-25T10:20:00Z');
    expect(nextDigestAt(now, 8, 'UTC')).toEqual(
      new Date('2026-12-26T08:00:00Z'),
    );
    expect(nextDigestAt(now, 11, 'UTC')).toEqual(
      new Date('2026-12-25T11:00:00Z'),
    );
    // Amsterdam is UTC+1 in winter.
    expect(nextDigestAt(now, 8, 'Europe/Amsterdam')).toEqual(
      new Date('2026-12-26T07:00:00Z'),
    );
    // Kolkata is UTC+5:30.
    expect(nextDigestAt(now, 18, 'Asia/Kolkata')).toEqual(
      new Date('2026-12-25T12:30:00Z'),
    );
  });

  it('is never now, and skips an hour a clock change leaves out', () => {
    expect(nextDigestAt(new Date('2026-12-25T08:00:00Z'), 8, 'UTC')).toEqual(
      new Date('2026-12-26T08:00:00Z'),
    );
    // 2:00 doesn't exist in Amsterdam on 29 March 2026.
    expect(
      nextDigestAt(new Date('2026-03-28T12:00:00Z'), 2, 'Europe/Amsterdam'),
    ).toEqual(new Date('2026-03-30T00:00:00Z'));
  });

  it('knows time zones', () => {
    expect(isTimeZone('Europe/Amsterdam')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
  });
});
