import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  type Env,
  type RateLimitCount,
  RateLimitStore,
  type RateLimitResult,
} from '@pistis/core';

/**
 * A login's key: normalized like the password identity's subject
 * (`PasswordsService`), then hashed, so the table of counts holds no logins
 * (often email addresses).
 */
function loginKey(login: string): string {
  return createHash('sha256').update(login.trim().toLowerCase()).digest('hex');
}

const ALLOWED: RateLimitResult = {
  allowed: true,
  remaining: Number.POSITIVE_INFINITY,
};

/**
 * Pistis's rate limits (`../docs/api.md`, Rate limiting), counted in
 * Pistis's database by Krepis's `RateLimitStore` (`rate_limit_windows`), so
 * every instance shares them. Windows are aligned to their length.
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
  private readonly perAddress: number;
  private readonly perLogin: number;
  private readonly windowMs: number;
  private readonly tokenLimit: number;

  constructor(
    config: ConfigService<Env, true>,
    private readonly store: RateLimitStore,
  ) {
    this.windowMs =
      config.get('SIGN_IN_FAILURE_WINDOW_SECONDS', { infer: true }) * 1000;
    this.perAddress = config.get('SIGN_IN_FAILURES_PER_IP', { infer: true });
    this.perLogin = config.get('SIGN_IN_FAILURES_PER_LOGIN', { infer: true });
    this.tokenLimit = config.get('TOKEN_REQUESTS_PER_IP_PER_MINUTE', {
      infer: true,
    });
  }

  /** Whether a password sign-in from `address` for `login` may be tried. */
  async signInAllowed(
    address: string,
    login: string,
  ): Promise<RateLimitResult> {
    const [byAddress, byLogin] = await Promise.all([
      this.store.peek(this.byAddress(address)),
      this.store.peek(this.byLogin(login)),
    ]);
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
      // The attempts left: `peek` answers what's left after one more.
      remaining: Math.min(byAddress.remaining, byLogin.remaining) + 1,
    };
  }

  async signInFailed(address: string, login: string): Promise<void> {
    await Promise.all([
      this.store.take(this.byAddress(address)),
      this.store.take(this.byLogin(login)),
    ]);
  }

  async signInSucceeded(login: string): Promise<void> {
    await this.store.reset(this.byLogin(login).key);
  }

  /** Counts one request to the token endpoint from `address`. */
  async tokenRequest(address: string): Promise<RateLimitResult> {
    if (this.tokenLimit <= 0) {
      return ALLOWED;
    }
    return this.store.take({
      key: `token.requests:address:${address}`,
      limit: this.tokenLimit,
      windowMs: 60_000,
    });
  }

  private byAddress(address: string): RateLimitCount {
    return {
      key: `sign-in.failures:address:${address}`,
      limit: this.perAddress,
      windowMs: this.windowMs,
    };
  }

  private byLogin(login: string): RateLimitCount {
    return {
      key: `sign-in.failures:login:${loginKey(login)}`,
      limit: this.perLogin,
      windowMs: this.windowMs,
    };
  }
}
