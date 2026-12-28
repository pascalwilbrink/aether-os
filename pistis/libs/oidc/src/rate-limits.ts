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
  private readonly emailsPerAddress: number;
  private readonly emailsPerLogin: number;
  private readonly secondFactorPerUser: number;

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
    this.emailsPerAddress = config.get('ACCOUNT_EMAILS_PER_IP', {
      infer: true,
    });
    this.emailsPerLogin = config.get('ACCOUNT_EMAILS_PER_LOGIN', {
      infer: true,
    });
    this.secondFactorPerUser = config.get('SECOND_FACTOR_FAILURES_PER_USER', {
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

  /** Whether a sign-in without a login (a passkey alone) may be tried from `address`. */
  addressAllowed(address: string): Promise<RateLimitResult> {
    return this.store.peek(this.byAddress(address));
  }

  /** Counts a failed sign-in without a login (a passkey that didn't verify) for `address`. */
  async addressFailed(address: string): Promise<void> {
    await this.store.take(this.byAddress(address));
  }

  async signInSucceeded(login: string): Promise<void> {
    await this.store.reset(this.byLogin(login).key);
  }

  /**
   * Whether a second factor may be tried for `userId` (`docs/mfa.md`,
   * Signing in): wrong codes per user (`SECOND_FACTOR_FAILURES_PER_USER`)
   * in the sign-in window. Checked before the password is asked for again,
   * too, so knowing the password doesn't buy more guesses.
   */
  secondFactorAllowed(userId: string): Promise<RateLimitResult> {
    return this.store.peek(this.secondFactorOf(userId));
  }

  /**
   * Counts a wrong code for the user and, like a wrong password, for the
   * address; whether another may be tried.
   */
  async secondFactorFailed(address: string, userId: string): Promise<boolean> {
    const [, byUser] = await Promise.all([
      this.store.take(this.byAddress(address)),
      this.store.take(this.secondFactorOf(userId)),
    ]);
    return byUser.allowed && byUser.remaining > 0;
  }

  async secondFactorSucceeded(userId: string): Promise<void> {
    await this.store.reset(this.secondFactorOf(userId).key);
  }

  /**
   * Counts one request for an emailed link (a password reset or an
   * address's verification) from `address` for `login`, per hour: every
   * request counts, whether or not the login exists, so the answer says
   * nothing about which do. Both are looked at before either counts.
   */
  async accountEmailRequest(
    address: string,
    login: string,
  ): Promise<RateLimitResult> {
    const counts: RateLimitCount[] = [
      {
        key: `account-emails:address:${address}`,
        limit: this.emailsPerAddress,
        windowMs: 3_600_000,
      },
      {
        key: `account-emails:login:${loginKey(login)}`,
        limit: this.emailsPerLogin,
        windowMs: 3_600_000,
      },
    ];
    const peeked = await Promise.all(counts.map((c) => this.store.peek(c)));
    const refused = peeked.filter((result) => !result.allowed);
    if (refused.length) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          ...refused.map((result) =>
            result.allowed ? 0 : result.retryAfterSeconds,
          ),
        ),
      };
    }
    const taken = await Promise.all(counts.map((c) => this.store.take(c)));
    return taken.find((result) => !result.allowed) ?? taken[0];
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

  private secondFactorOf(userId: string): RateLimitCount {
    return {
      key: `second-factor.failures:user:${userId}`,
      limit: this.secondFactorPerUser,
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
