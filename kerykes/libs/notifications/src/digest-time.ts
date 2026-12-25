/** Whether `timeZone` is an IANA time zone this runtime knows. */
export function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const QUARTER_HOUR_MS = 15 * 60_000;

/**
 * When a digest is next due (docs/notifications.md, Preferences): the first
 * moment after `now` that is `hour`:00 in `timeZone`. Time zones' offsets
 * are whole quarter hours, so it looks at each quarter hour of the next two
 * days (an hour a clock change skips finds the next day's). An unknown time
 * zone is UTC.
 */
export function nextDigestAt(now: Date, hour: number, timeZone: string): Date {
  const zone = isTimeZone(timeZone) ? timeZone : 'UTC';
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  let at = Math.floor(now.getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
  for (let i = 0; i < 4 * 50; i++) {
    at += QUARTER_HOUR_MS;
    const parts = format.formatToParts(new Date(at));
    const value = (type: string) =>
      Number(parts.find((part) => part.type === type)?.value);
    if (value('hour') === hour && value('minute') === 0) {
      return new Date(at);
    }
  }
  return new Date(now.getTime() + 24 * 3_600_000);
}
