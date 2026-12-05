import { describe, expect, it } from 'vitest';

import { RateLimiter } from './rate-limiter.js';

function limiter(limit: number, windowMs: number, maxKeys?: number) {
  let now = 1_000_000;
  const rateLimiter = new RateLimiter({
    limit,
    windowMs,
    maxKeys,
    now: () => now,
  });
  return {
    rateLimiter,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('RateLimiter', () => {
  it('allows up to the limit in a window, then refuses until it ends', () => {
    const { rateLimiter, advance } = limiter(3, 60_000);

    expect(rateLimiter.take('a')).toEqual({ allowed: true, remaining: 2 });
    rateLimiter.take('a');
    expect(rateLimiter.take('a')).toEqual({ allowed: true, remaining: 0 });
    expect(rateLimiter.take('a')).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });

    advance(59_500);
    expect(rateLimiter.take('a')).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });

    advance(500);
    expect(rateLimiter.take('a')).toEqual({ allowed: true, remaining: 2 });
  });

  it('counts each key on its own', () => {
    const { rateLimiter } = limiter(1, 1000);

    expect(rateLimiter.take('a').allowed).toBe(true);
    expect(rateLimiter.take('a').allowed).toBe(false);
    expect(rateLimiter.take('b').allowed).toBe(true);
  });

  it('checks without counting, and forgets a key on reset', () => {
    const { rateLimiter } = limiter(2, 1000);

    expect(rateLimiter.check('a')).toEqual({ allowed: true, remaining: 2 });
    rateLimiter.take('a');
    rateLimiter.take('a');
    expect(rateLimiter.check('a').allowed).toBe(false);
    expect(rateLimiter.check('a').allowed).toBe(false);

    rateLimiter.reset('a');
    expect(rateLimiter.check('a')).toEqual({ allowed: true, remaining: 2 });
  });

  it('keeps at most maxKeys, dropping expired windows first, then the oldest', () => {
    const { rateLimiter, advance } = limiter(1, 1000, 2);

    rateLimiter.take('old');
    advance(1000);
    rateLimiter.take('a');
    rateLimiter.take('b'); // 'old' has expired: dropped
    expect(rateLimiter.check('a').allowed).toBe(false);
    expect(rateLimiter.check('b').allowed).toBe(false);

    rateLimiter.take('c'); // full of live windows: 'a', the oldest, goes
    expect(rateLimiter.check('a').allowed).toBe(true);
    expect(rateLimiter.check('b').allowed).toBe(false);
    expect(rateLimiter.check('c').allowed).toBe(false);
  });

  it('refuses a limit or window below 1', () => {
    expect(() => new RateLimiter({ limit: 0, windowMs: 1000 })).toThrow();
    expect(() => new RateLimiter({ limit: 1, windowMs: 0 })).toThrow();
  });
});
