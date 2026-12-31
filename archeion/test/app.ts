import { OrganizationFiles } from '@aether-os/krepis';
import { CapturedOrganizationFiles } from '@aether-os/krepis/testing';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import {
  EventConsumer,
  type OrganizationRole,
  type ProjectRole,
} from '@aether-os/krepis';
import { configureArcheionApp } from '@archeion/core';
import { PackageStore } from '@archeion/packages';
import { PolisClient } from '@archeion/tenancy';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';
import { FakePackageStore } from './fake-package-store.js';
import { FakePolis } from './fake-polis.js';
import { tokens } from './tokens.js';

/**
 * The whole Archeion app, configured as in server.ts, on an empty database,
 * with `polis` (a `FakePolis`, everything active unless a test says
 * otherwise) in place of Polis and `store` (a `FakePackageStore`) in place
 * of Loculus.
 */
export async function createApp({
  polis = new FakePolis(),
  store = new FakePackageStore(),
}: { polis?: FakePolis; store?: FakePackageStore } = {}): Promise<{
  app: INestApplication<App>;
  polis: FakePolis;
  store: FakePackageStore;
}> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PolisClient)
    .useValue(polis)
    .overrideProvider(PackageStore)
    .useValue(store)
    .overrideProvider(OrganizationFiles)
    .useValue(new CapturedOrganizationFiles())
    .compile();
  const app = configureArcheionApp(
    moduleRef.createNestApplication({ logger: false }),
  );
  await app.init();
  // The consumer's queues exist before a test publishes or closes the app.
  await app.get(EventConsumer).ready();
  await resetDatabase(app);
  return { app: app as INestApplication<App>, polis, store };
}

export type Client = ReturnType<typeof request.agent>;

const client = (app: INestApplication<App>, token: string): Client =>
  request.agent(app.getHttpServer()).set('authorization', `Bearer ${token}`);

/** A person in an organization, with these roles. */
export const asMember = async (
  app: INestApplication<App>,
  organizationId: string,
  roles: OrganizationRole[],
  projectRoles?: Record<string, ProjectRole>,
) =>
  client(
    app,
    await tokens.user({ sub: 'user-1', organizationId, roles, projectRoles }),
  );

/** A platform service's own token (no organization), e.g. Initium's. */
export const asPlatform = async (
  app: INestApplication<App>,
  scopes: string[],
) => client(app, await tokens.service('initium', scopes));
