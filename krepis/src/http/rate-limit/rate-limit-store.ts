import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import type { RateLimitResult } from '../rate-limiter.js';

/** One count: a key, a limit and a window. */
export interface RateLimitCount {
  key: string;
  limit: number;
  windowMs: number;
}

/**
 * Where a service's counts live. Windows are fixed and aligned to their
 * length (a minute's window starts on the minute), so every instance
 * counts in the same one. `take` counts one and answers whether it was
 * within the limit; `peek` only looks (for `failuresOnly` rules); `reset`
 * forgets a key's count (Pistis, after a successful sign-in).
 */
export abstract class RateLimitStore {
  abstract take(count: RateLimitCount, now?: number): Promise<RateLimitResult>;
  abstract peek(count: RateLimitCount, now?: number): Promise<RateLimitResult>;
  abstract reset(key: string): Promise<void>;
}

function windowStartOf(now: number, windowMs: number): number {
  return Math.floor(now / windowMs) * windowMs;
}

function answer(
  count: number,
  { limit, windowMs }: RateLimitCount,
  windowStart: number,
  now: number,
): RateLimitResult {
  if (count > limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((windowStart + windowMs - now) / 1000),
      ),
    };
  }
  return { allowed: true, remaining: limit - count };
}

/**
 * Counts in memory, per process: N instances allow up to N times a limit.
 * For a service with one instance, and tests. Keeps at most `maxKeys`
 * windows (100,000), dropping ended ones, then the oldest.
 */
export class MemoryRateLimitStore extends RateLimitStore {
  private readonly windows = new Map<
    string,
    { start: number; count: number }
  >();

  constructor(private readonly maxKeys = 100_000) {
    super();
  }

  take(count: RateLimitCount, now = Date.now()): Promise<RateLimitResult> {
    const start = windowStartOf(now, count.windowMs);
    let window = this.windows.get(count.key);
    if (!window || window.start < start) {
      if (!window && this.windows.size >= this.maxKeys) {
        this.evict(now);
      }
      window = { start, count: 0 };
      this.windows.set(count.key, window);
    }
    window.count = Math.min(window.count + 1, count.limit + 1);
    return Promise.resolve(answer(window.count, count, window.start, now));
  }

  peek(count: RateLimitCount, now = Date.now()): Promise<RateLimitResult> {
    const start = windowStartOf(now, count.windowMs);
    const window = this.windows.get(count.key);
    const current = window && window.start >= start ? window : undefined;
    // Refused once the next one wouldn't fit.
    return Promise.resolve(
      answer((current?.count ?? 0) + 1, count, current?.start ?? start, now),
    );
  }

  reset(key: string): Promise<void> {
    this.windows.delete(key);
    return Promise.resolve();
  }

  private evict(now: number): void {
    for (const [key, window] of this.windows) {
      // Ended windows (all windows are at most a day: anything older).
      if (window.start + 86_400_000 < now) {
        this.windows.delete(key);
      }
    }
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.windows.delete(oldest);
    }
  }
}

/**
 * Counts in the service's own Postgres (`rate_limit_windows`), one
 * statement per count, so every instance shares them. If the database
 * doesn't answer, the request is allowed (with a warning): limits protect
 * the service, they shouldn't take it down.
 */
export class PostgresRateLimitStore extends RateLimitStore {
  private readonly logger = new Logger(PostgresRateLimitStore.name);

  constructor(private readonly dataSource: DataSource) {
    super();
  }

  async take(
    count: RateLimitCount,
    now = Date.now(),
  ): Promise<RateLimitResult> {
    const start = windowStartOf(now, count.windowMs);
    try {
      // A newer window starts the count again; an instance whose clock is
      // behind counts in the newer one. Past the limit the count stops
      // growing.
      const rows: { count: number; window_start: Date }[] =
        await this.dataSource.query(
          `INSERT INTO rate_limit_windows (key, window_start, count, expires_at)
           VALUES ($1, $2, 1, $3)
           ON CONFLICT (key) DO UPDATE SET
             count = CASE
               WHEN EXCLUDED.window_start > rate_limit_windows.window_start THEN 1
               ELSE LEAST(rate_limit_windows.count + 1, $4)
             END,
             window_start = GREATEST(rate_limit_windows.window_start, EXCLUDED.window_start),
             expires_at = GREATEST(rate_limit_windows.expires_at, EXCLUDED.expires_at)
           RETURNING count, window_start`,
          [
            count.key,
            new Date(start),
            new Date(start + count.windowMs),
            count.limit + 1,
          ],
        );
      const [row] = rows;
      return answer(row.count, count, row.window_start.getTime(), now);
    } catch (error) {
      this.logger.warn(
        `Rate limit ${count.key} not counted: ${(error as Error).message}`,
      );
      return { allowed: true, remaining: count.limit };
    }
  }

  async peek(
    count: RateLimitCount,
    now = Date.now(),
  ): Promise<RateLimitResult> {
    const start = windowStartOf(now, count.windowMs);
    try {
      const rows: { count: number; window_start: Date }[] =
        await this.dataSource.query(
          `SELECT count, window_start FROM rate_limit_windows
           WHERE key = $1 AND window_start >= $2`,
          [count.key, new Date(start)],
        );
      const [row] = rows;
      return answer(
        (row?.count ?? 0) + 1,
        count,
        row?.window_start.getTime() ?? start,
        now,
      );
    } catch (error) {
      this.logger.warn(
        `Rate limit ${count.key} not read: ${(error as Error).message}`,
      );
      return { allowed: true, remaining: count.limit };
    }
  }

  async reset(key: string): Promise<void> {
    try {
      await this.dataSource.query(
        'DELETE FROM rate_limit_windows WHERE key = $1',
        [key],
      );
    } catch (error) {
      this.logger.warn(
        `Rate limit ${key} not reset: ${(error as Error).message}`,
      );
    }
  }

  /** Deletes ended windows, 1,000 at a time; answers how many. */
  async prune(now = new Date()): Promise<number> {
    let deleted = 0;
    for (;;) {
      const result: [unknown[], number] = await this.dataSource.query(
        `DELETE FROM rate_limit_windows WHERE key IN (
           SELECT key FROM rate_limit_windows WHERE expires_at < $1
           LIMIT 1000 FOR UPDATE SKIP LOCKED)`,
        [now],
      );
      const count = result[1];
      deleted += count;
      if (count < 1000) {
        return deleted;
      }
    }
  }
}
