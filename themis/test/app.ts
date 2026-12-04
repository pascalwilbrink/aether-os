import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types.js';

import { configureHttpApp } from '@themis/core';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';

/** The whole Themis app, configured as in server.ts, on an empty database. */
export async function createApp(): Promise<{ app: INestApplication<App> }> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = configureHttpApp(
    moduleRef.createNestApplication({ logger: false }),
  );
  await app.init();
  await resetDatabase(app);
  return { app: app as INestApplication<App> };
}
