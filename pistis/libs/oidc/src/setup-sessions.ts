import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';

import type { Env } from '@pistis/core';

import { DEVELOPMENT_COOKIE_KEY } from './oidc-provider.service.js';

/** The root account's session cookie, only sent to `/setup`. */
export const SETUP_COOKIE = 'pistis.setup';
/** How long a root sign-in lasts. */
export const SETUP_SESSION_SECONDS = 15 * 60;

/** A signed-in root session: what it was issued for, and its own nonce. */
export interface SetupSession {
  /** The root account's `configuredAt` then: a new password ends it. */
  configuredAt: number;
  nonce: string;
}

const base64url = (value: Buffer | string) =>
  Buffer.from(value).toString('base64url');

/**
 * Sessions of the root account on `/setup` (CLAUDE.md, Root account): a
 * cookie signed with Pistis's cookie keys (`PISTIS_COOKIE_KEYS`, the first
 * signs), `HttpOnly`, `SameSite=Strict`, for 15 minutes, never a token.
 * Every form also carries a value derived from the session (`csrf`).
 */
@Injectable()
export class SetupSessions {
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

  start(res: Response, configuredAt: Date, now = Date.now()): SetupSession {
    const session = {
      configuredAt: configuredAt.getTime(),
      nonce: base64url(randomBytes(16)),
    };
    const payload = base64url(
      JSON.stringify({ ...session, exp: now + SETUP_SESSION_SECONDS * 1000 }),
    );
    res.cookie(SETUP_COOKIE, `${payload}.${this.sign(payload, this.keys[0])}`, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.secure,
      path: '/setup',
      maxAge: SETUP_SESSION_SECONDS * 1000,
    });
    return session;
  }

  /** The request's session, or null (none, expired, or not signed by a key). */
  read(req: Request, now = Date.now()): SetupSession | null {
    const cookie = cookieValue(req.headers.cookie, SETUP_COOKIE);
    const [payload, signature] = cookie?.split('.') ?? [];
    if (!payload || !signature) {
      return null;
    }
    const given = Buffer.from(signature, 'base64url');
    const valid = this.keys.some((key) => {
      const expected = Buffer.from(this.sign(payload, key), 'base64url');
      return (
        expected.length === given.length && timingSafeEqual(expected, given)
      );
    });
    if (!valid) {
      return null;
    }
    try {
      const data = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as { configuredAt: number; nonce: string; exp: number };
      if (typeof data.exp !== 'number' || data.exp <= now) {
        return null;
      }
      return { configuredAt: data.configuredAt, nonce: data.nonce };
    } catch {
      return null;
    }
  }

  end(res: Response): void {
    res.clearCookie(SETUP_COOKIE, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.secure,
      path: '/setup',
    });
  }

  /** The value every form of the session carries. */
  csrf(session: SetupSession): string {
    return this.sign(`csrf.${session.nonce}`, this.keys[0]);
  }

  checkCsrf(session: SetupSession, given: unknown): boolean {
    const expected = Buffer.from(this.csrf(session));
    const actual = Buffer.from(typeof given === 'string' ? given : '');
    return (
      expected.length === actual.length && timingSafeEqual(expected, actual)
    );
  }

  private sign(value: string, key: string): string {
    return createHmac('sha256', key).update(value).digest('base64url');
  }
}

export function cookieValue(
  header: string | undefined,
  name: string,
): string | null {
  for (const part of header?.split(';') ?? []) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}
