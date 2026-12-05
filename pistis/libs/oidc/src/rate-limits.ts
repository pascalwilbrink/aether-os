import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { type Env, RateLimiter, type RateLimitResult } from '@pistis/core';

/** The same normalization as a password identity's login (`PasswordsService`). */
function loginKey(login: string): string {
  return login.trim().toLowerCase();
}

/**
 * Pistis's rate limits (`../docs/api.md`, Rate limiting), in memory per
 * process, like Krepis's `RateLimiter`:
 *
 * - **Password sign-in**: failed attempts, per client address
 *   (`SIGN_IN_FAILURES_PER_IP`) and per login (`SIGN_IN_FAILURES_PER_LOGIN`),
 *   in a window of `SIGN_IN_FAILURE_WINDOW_SECONDS`. Only failures count,
 *   so many people signing in from one address (an office behind NAT) are
 *   never refused; a successful sign-in clears its login's count. Past
 *   either limit, the sign-in page answers `429` before checking the
 *   password, whether or not the login exists.
 * - **The token endpoint**: requests per client address and minute
 *   (`TOKEN_REQUESTS_PER_IP_PER_MINUTE`; 0 turns it off).
 */
@Injectable()
export class RateLimits {
  private readonly failuresByAddress: RateLimiter;
  private readonly failuresByLogin: RateLimiter;
  private readonly tokenRequests?: RateLimiter;

  constructor(config: ConfigService<Env, true>) {
    const windowMs =
      config.get('SIGN_IN_FAILURE_WINDOW_SECONDS', { infer: true }) * 1000;
    this.failuresByAddress = new RateLimiter({
      limit: config.get('SIGN_IN_FAILURES_PER_IP', { infer: true }),
      windowMs,
    });
    this.failuresByLogin = new RateLimiter({
      limit: config.get('SIGN_IN_FAILURES_PER_LOGIN', { infer: true }),
      windowMs,
    });
    const tokenLimit = config.get('TOKEN_REQUESTS_PER_IP_PER_MINUTE', {
      infer: true,
    });
    if (tokenLimit > 0) {
      this.tokenRequests = new RateLimiter({
        limit: tokenLimit,
        windowMs: 60_000,
      });
    }
  }

  /** Whether a password sign-in from `address` for `login` may be tried. */
  signInAllowed(address: string, login: string): RateLimitResult {
    const byAddress = this.failuresByAddress.check(address);
    const byLogin = this.failuresByLogin.check(loginKey(login));
    if (!byAddress.allowed || !byLogin.allowed) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          byAddress.allowed ? 0 : byAddress.retryAfterSeconds,
          byLogin.allowed ? 0 : byLogin.retryAfterSeconds,
        ),
      };
    }
    return {
      allowed: true,
      remaining: Math.min(byAddress.remaining, byLogin.remaining),
    };
  }

  signInFailed(address: string, login: string): void {
    this.failuresByAddress.take(address);
    this.failuresByLogin.take(loginKey(login));
  }

  signInSucceeded(login: string): void {
    this.failuresByLogin.reset(loginKey(login));
  }

  /** Counts one request to the token endpoint from `address`. */
  tokenRequest(address: string): RateLimitResult {
    return (
      this.tokenRequests?.take(address) ?? {
        allowed: true,
        remaining: Number.POSITIVE_INFINITY,
      }
    );
  }
}
