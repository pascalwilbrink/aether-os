import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { EventConsumer } from '@aether-os/krepis';
import { configureHttpApp } from '@initium/core';
import { KairosGateway, PolisGateway, PylonGateway } from '@initium/onboarding';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';
import { FakeKairos } from './fake-kairos.js';
import { FakePolis } from './fake-polis.js';
import { FakePylon } from './fake-pylon.js';
import { tokens } from './tokens.js';

/** The whole Initium app, configured as in main.ts, on an empty database. */
export async function createApp(): Promise<{
  app: INestApplication<App>;
  polis: FakePolis;
  pylon: FakePylon;
  kairos: FakeKairos;
}> {
  const polis = new FakePolis();
  const pylon = new FakePylon();
  const kairos = new FakeKairos();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PolisGateway)
    .useValue(polis)
    .overrideProvider(PylonGateway)
    .useValue(pylon)
    .overrideProvider(KairosGateway)
    .useValue(kairos)
    .compile();
  const app = configureHttpApp(
    moduleRef.createNestApplication({ logger: false }),
  );
  await app.init();
  // The consumer's queues exist before a test publishes or closes the app.
  await app.get(EventConsumer).ready();
  await resetDatabase(app);
  return { app: app as INestApplication<App>, polis, pylon, kairos };
}

export type Client = ReturnType<typeof request.agent>;

export const client = (app: INestApplication<App>, token: string): Client =>
  request.agent(app.getHttpServer()).set('authorization', `Bearer ${token}`);

/** A signed-in person: without an organization, or with a token for one. */
export const asPerson = async (
  app: INestApplication<App>,
  sub: string,
  organizationId?: string,
) =>
  client(
    app,
    await tokens.user({
      sub,
      organizationId,
      roles: organizationId ? ['owner'] : undefined,
    }),
  );
