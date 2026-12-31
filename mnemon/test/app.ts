import { OrganizationFiles } from '@aether-os/krepis';
import { CapturedOrganizationFiles } from '@aether-os/krepis/testing';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { EventConsumer } from '@aether-os/krepis';
import { configureHttpApp } from '@mnemon/core';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';
import { tokens } from './tokens.js';

/** The whole Mnemon app, configured as in server.ts, on an empty database. */
export async function createApp(): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(OrganizationFiles)
    .useValue(new CapturedOrganizationFiles())
    .compile();
  const app = configureHttpApp(
    moduleRef.createNestApplication({ logger: false }),
  );
  await app.init();
  // The consumer's queues exist before a test publishes or closes the app.
  await app.get(EventConsumer).ready();
  await resetDatabase(app);
  return app as INestApplication<App>;
}

/** A member of an organization with a role there. */
export const asMember = async (
  app: INestApplication<App>,
  organizationId: string,
  role: 'owner' | 'admin' | 'member' | 'viewer',
  sub = `user-${role}`,
) =>
  request
    .agent(app.getHttpServer())
    .set(
      'authorization',
      `Bearer ${await tokens.user({ sub, organizationId, roles: [role] })}`,
    );
