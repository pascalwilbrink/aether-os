import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import type { Env } from '@pistis/core';

import { DEVELOPMENT_COOKIE_KEY } from './oidc-provider.service.js';
import { cookieValue } from './setup-sessions.js';

/** The Security page's session cookie, only sent to `/account`. */
export const ACCOUNT_COOKIE = 'pistis.account';
/** How long a sign-in to the Security page lasts. */
export const ACCOUNT_SESSION_SECONDS = 15 * 60;
/** How long the code step waits after the password. */
export const ACCOUNT_CODE_SECONDS = 5 * 60;
/** How recent the sign-in must be to change factors (`docs/mfa.md`, Fresh sign-in). */
export const ACCOUNT_FRESH_SECONDS = 5 * 60;

export interface AccountSession {
  userId: string;
  /** When the person signed in to it (ms). */
  signedInAt: number;
  /** False between the password and the second factor. */
  complete: boolean;
  nonce: string;
}

const base64url = (value: Buffer | string) =>
  Buffer.from(value).toString('base64url');

/**
 * Sessions of Pistis's Security page (`/account/security`, `docs/mfa.md`,
 * Managing factors): a cookie signed with `PISTIS_COOKIE_KEYS` like
 * `/setup`'s, `HttpOnly`, `SameSite=Strict`, `Path=/account`, for 15
 * minutes after the password and second factor (5 between them), never a
 * token. Changes need a sign-in under 5 minutes old (`isFresh`); forms
 * carry a value derived from the session (`csrf`).
 */
@Injectable()
export class AccountSessions {
  private readonly keys: string[];
  private readonly secure: boolean;

  constructor(config: ConfigService<Env, true>) {
    this.keys = config.get('PISTIS_COOKIE_KEYS', { infer: true }) ?? [
      DEVELOPMENT_COOKIE_KEY,
    ];
    this.secure = config
      .get('PISTIS_ISSUER', { infer: true })
      .startsWith('https:');
  }

  start(
    res: Response,
    userId: string,
    complete: boolean,
    now = Date.now(),
  ): AccountSession {
    const session = {
      userId,
      signedInAt: now,
      complete,
      nonce: base64url(randomBytes(16)),
    };
    const seconds = complete ? ACCOUNT_SESSION_SECONDS : ACCOUNT_CODE_SECONDS;
    const payload = base64url(
      JSON.stringify({ ...session, exp: now + seconds * 1000 }),
    );
    res.cookie(
      ACCOUNT_COOKIE,
      `${payload}.${this.sign(payload, this.keys[0])}`,
      {
        httpOnly: true,
        sameSite: 'strict',
        secure: this.secure,
        path: '/account',
        maxAge: seconds * 1000,
      },
    );
    return session;
  }

  /** The request's session, or null (none, expired, or not signed by a key). */
  read(req: Request, now = Date.now()): AccountSession | null {
    const cookie = cookieValue(req.headers.cookie, ACCOUNT_COOKIE);
    const [payload, signature] = cookie?.split('.') ?? [];
    if (!payload || !signature) return null;
    const given = Buffer.from(signature, 'base64url');
    const valid = this.keys.some((key) => {
      const expected = Buffer.from(this.sign(payload, key), 'base64url');
      return (
        expected.length === given.length && timingSafeEqual(expected, given)
      );
    });
    if (!valid) return null;
    try {
      const data = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as Partial<AccountSession> & { exp?: number };
      if (
        typeof data.exp !== 'number' ||
        data.exp <= now ||
        typeof data.userId !== 'string' ||
        typeof data.signedInAt !== 'number' ||
        typeof data.nonce !== 'string'
      ) {
        return null;
      }
      return {
        userId: data.userId,
        signedInAt: data.signedInAt,
        complete: data.complete === true,
        nonce: data.nonce,
      };
    } catch {
      return null;
    }
  }

  /** Whether the session's sign-in is recent enough to change factors. */
  isFresh(session: AccountSession, now = Date.now()): boolean {
    return (
      session.complete &&
      now - session.signedInAt < ACCOUNT_FRESH_SECONDS * 1000
    );
  }

  end(res: Response): void {
    res.clearCookie(ACCOUNT_COOKIE, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.secure,
      path: '/account',
    });
  }

  csrf(session: AccountSession): string {
    return this.sign(`csrf.${session.nonce}`, this.keys[0]);
  }

  checkCsrf(session: AccountSession, given: unknown): boolean {
    const expected = Buffer.from(this.csrf(session));
    const actual = Buffer.from(typeof given === 'string' ? given : '');
    return (
      expected.length === actual.length && timingSafeEqual(expected, actual)
    );
  }

  private sign(value: string, key: string): string {
    return createHmac('sha256', `account.${key}`)
      .update(value)
      .digest('base64url');
  }
}
