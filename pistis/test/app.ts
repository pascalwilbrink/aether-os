import { OrganizationFiles } from '@aether-os/krepis';
import { CapturedOrganizationFiles } from '@aether-os/krepis/testing';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types.js';

import request from 'supertest';

import { EventConsumer, RateLimitStore } from '@aether-os/krepis';
import { EmailSender, type EmailMessage } from '@pistis/core';
import {
  configurePistisApp,
  PolisDirectory,
  RateLimits,
  TokenSigner,
} from '@pistis/oidc';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';
import { FakePolisDirectory } from './fake-polis-directory.js';

/**
 * The whole Pistis app, configured as in main.ts, on an empty database, with
 * Polis replaced by `polis` (memberships and organizations set by the test),
 * the rate limits by `rateLimits` when given (`testRateLimits`), and the
 * email sender by `emails` (`CapturedEmails`).
 */
export async function createApp(
  polis = new FakePolisDirectory(),
  options: { rateLimits?: RateLimitSettings; emails?: EmailSender } = {},
): Promise<INestApplication<App>> {
  let builder = Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PolisDirectory)
    .useValue(polis);
  if (options.rateLimits) {
    const settings = options.rateLimits;
    builder = builder.overrideProvider(RateLimits).useFactory({
      inject: [RateLimitStore],
      factory: (store: RateLimitStore) => testRateLimits(settings, store),
    });
  }
  if (options.emails) {
    builder = builder.overrideProvider(EmailSender).useValue(options.emails);
  }
  // Its part of an export, kept in memory (docs/export.md).
  builder = builder
    .overrideProvider(OrganizationFiles)
    .useValue(new CapturedOrganizationFiles());
  const moduleRef = await builder.compile();
  const app = configurePistisApp(
    moduleRef.createNestApplication({ logger: false }),
  );
  await app.init();
  // The consumer's queues exist before a test publishes or closes the app.
  await app.get(EventConsumer).ready();
  await resetDatabase(app);

  return app as INestApplication<App>;
}

/** A valid UUID that no resource has. */
export const MISSING_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

/**
 * A client of Pistis's API as a platform operator would be: a service token
 * with `platform:read` and `platform:manage` (as the dev `operator` client
 * has), signed with the app's own keys.
 */
export async function operatorAgent(app: INestApplication<App>) {
  const token = await app.get(TokenSigner).sign(
    {
      sub: 'operator',
      sub_type: 'service',
      scope: 'platform:read platform:manage',
    },
    600,
  );
  return request
    .agent(app.getHttpServer())
    .set('authorization', `Bearer ${token}`);
}

/** A member of an organization (a user token for it), with these roles. */
export async function memberAgent(
  app: INestApplication<App>,
  organizationId: string,
  roles: string[],
  sub = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a00',
) {
  const token = await app.get(TokenSigner).sign(
    {
      sub,
      sub_type: 'user',
      org_id: organizationId,
      org_roles: roles,
      project_roles: {},
      scope: 'api',
    },
    600,
  );
  return request
    .agent(app.getHttpServer())
    .set('authorization', `Bearer ${token}`);
}

/** A platform service with only `platform:read` (e.g. Kerykes). */
export async function readerAgent(app: INestApplication<App>) {
  const token = await app
    .get(TokenSigner)
    .sign({ sub: 'kerykes', sub_type: 'service', scope: 'platform:read' }, 600);
  return request
    .agent(app.getHttpServer())
    .set('authorization', `Bearer ${token}`);
}

/** Rate limit settings for `createApp` (the rest as configured). */
export type RateLimitSettings = Partial<Record<string, number>>;

/** Rate limits with these settings, counting in `store`. */
export function testRateLimits(
  settings: RateLimitSettings,
  store: RateLimitStore,
) {
  const defaults: Record<string, number> = {
    SIGN_IN_FAILURES_PER_IP: 100,
    SIGN_IN_FAILURES_PER_LOGIN: 10,
    SIGN_IN_FAILURE_WINDOW_SECONDS: 900,
    TOKEN_REQUESTS_PER_IP_PER_MINUTE: 600,
    ACCOUNT_EMAILS_PER_IP: 20,
    ACCOUNT_EMAILS_PER_LOGIN: 3,
    SECOND_FACTOR_FAILURES_PER_USER: 5,
  };
  const values = { ...defaults, ...settings };
  return new RateLimits(
    {
      get: (key: string) => values[key],
    } as unknown as ConstructorParameters<typeof RateLimits>[0],
    store,
  );
}

/** An email sender that keeps what it was asked to send, for tests. */
export class CapturedEmails extends EmailSender {
  readonly sent: EmailMessage[] = [];
  /** Tries refused while `failing` (as an SMTP server that's down). */
  failing = false;
  attempts = 0;

  send(message: EmailMessage): Promise<void> {
    this.attempts += 1;
    if (this.failing) {
      return Promise.reject(new Error('SMTP server unavailable'));
    }
    this.sent.push(message);
    return Promise.resolve();
  }

  /** The token in the last email's link. */
  lastToken(): string {
    const match = /token=([A-Za-z0-9_-]{43})/.exec(
      this.sent.at(-1)?.text ?? '',
    );
    if (!match) throw new Error('No link in the last email');
    return match[1];
  }
}
