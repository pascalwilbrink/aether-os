import { HttpStatus } from '@nestjs/common';

import { ProblemException } from './problem.exception.js';
import { ProblemCode } from './problem.js';

export interface RateLimiterOptions {
  /** Requests (or whatever is counted) allowed per key in one window. */
  limit: number;
  /** The window's length. */
  windowMs: number;
  /** The clock, for tests. */
  now?: () => number;
  /**
   * Keys kept at most; past it, expired windows are dropped, then the
   * oldest. Bounds the memory an attacker sending many keys can take.
   */
  maxKeys?: number;
}

/** What `RateLimiter.take` and `check` answer. */
export type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number };

interface Window {
  startedAt: number;
  count: number;
}

/**
 * A fixed-window counter per key (an IP address, a login), in memory
 * (`../docs/api.md`, Rate limiting). Each process counts on its own, so N
 * replicas allow up to N times the limit; a shared store comes when a
 * service runs several. `take` counts one and answers whether it was
 * within the limit; `check` only looks (to refuse before work that only
 * counts when it fails, like a wrong password, which then calls `take`);
 * `reset` forgets a key.
 */
export class RateLimiter {
  private readonly windows = new Map<string, Window>();
  private readonly now: () => number;
  private readonly maxKeys: number;

  constructor(private readonly options: RateLimiterOptions) {
    if (!(options.limit >= 1) || !(options.windowMs >= 1)) {
      throw new Error('A rate limit needs a limit and a window of at least 1.');
    }
    this.now = options.now ?? Date.now;
    this.maxKeys = options.maxKeys ?? 100_000;
  }

  take(key: string): RateLimitResult {
    const window = this.current(key) ?? this.open(key);
    if (window.count >= this.options.limit) {
      return this.refused(window);
    }
    window.count += 1;
    return { allowed: true, remaining: this.options.limit - window.count };
  }

  check(key: string): RateLimitResult {
    const window = this.current(key);
    if (!window) {
      return { allowed: true, remaining: this.options.limit };
    }
    return window.count >= this.options.limit
      ? this.refused(window)
      : { allowed: true, remaining: this.options.limit - window.count };
  }

  reset(key: string): void {
    this.windows.delete(key);
  }

  private current(key: string): Window | undefined {
    const window = this.windows.get(key);
    if (window && this.now() - window.startedAt >= this.options.windowMs) {
      this.windows.delete(key);
      return undefined;
    }
    return window;
  }

  private open(key: string): Window {
    if (this.windows.size >= this.maxKeys) {
      this.evict();
    }
    const window = { startedAt: this.now(), count: 0 };
    this.windows.set(key, window);
    return window;
  }

  private evict(): void {
    const now = this.now();
    for (const [key, window] of this.windows) {
      if (now - window.startedAt >= this.options.windowMs) {
        this.windows.delete(key);
      }
    }
    // Still full: drop the oldest (a Map keeps insertion order).
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.windows.delete(oldest);
    }
  }

  private refused(window: Window): RateLimitResult {
    const waitMs = window.startedAt + this.options.windowMs - this.now();
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)),
    };
  }
}

/** `429 RATE_LIMITED` with `Retry-After`, as problem details. */
export class RateLimitedException extends ProblemException {
  constructor(retryAfterSeconds: number, detail = 'Too many requests.') {
    super(
      HttpStatus.TOO_MANY_REQUESTS,
      ProblemCode.RATE_LIMITED,
      detail,
      {},
      { retryAfterSeconds },
    );
    this.name = 'RateLimitedException';
  }
}
