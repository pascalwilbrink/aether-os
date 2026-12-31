import { OrganizationFiles } from '@aether-os/krepis';
import { CapturedOrganizationFiles } from '@aether-os/krepis/testing';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import type { OrganizationRole, ProjectRole } from '@aether-os/krepis';
import { configureSynaxisApp, EventConsumer } from '@synaxis/core';
import { MeetingBotProvider } from '@synaxis/bots';
import { MediaFiles, RoomRecordingStorage } from '@synaxis/media';
import {
  MeetingConversations,
  RoomProvider,
  RoomTranscriber,
} from '@synaxis/meetings';
import { PolisClient } from '@synaxis/tenancy';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';
import { FakeBots, FakeMediaFiles } from './fake-bots.js';
import { FakeConversations } from './fake-conversations.js';
import { FakePolis } from './fake-polis.js';
import { FakeRooms, FakeTranscriber } from './fake-rooms.js';
import { FakeRoomRecordingStorage } from './fake-room-storage.js';
import { tokens } from './tokens.js';

/** The whole Synaxis app, configured as in server.ts, on an empty database. */
export async function createApp(): Promise<{
  app: INestApplication<App>;
  polis: FakePolis;
  bots: FakeBots;
  files: FakeMediaFiles;
  conversations: FakeConversations;
  rooms: FakeRooms;
  transcriber: FakeTranscriber;
  staging: FakeRoomRecordingStorage;
}> {
  const polis = new FakePolis();
  const bots = new FakeBots();
  const files = new FakeMediaFiles();
  const conversations = new FakeConversations();
  const rooms = new FakeRooms();
  const transcriber = new FakeTranscriber();
  const staging = new FakeRoomRecordingStorage();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PolisClient)
    .useValue(polis)
    .overrideProvider(MeetingBotProvider)
    .useValue(bots)
    .overrideProvider(MediaFiles)
    .useValue(files)
    .overrideProvider(MeetingConversations)
    .useValue(conversations)
    .overrideProvider(RoomProvider)
    .useValue(rooms)
    .overrideProvider(RoomTranscriber)
    .useValue(transcriber)
    .overrideProvider(RoomRecordingStorage)
    .useValue(staging)
    .overrideProvider(OrganizationFiles)
    .useValue(new CapturedOrganizationFiles())
    .compile();
  const app = configureSynaxisApp(
    moduleRef.createNestApplication({ logger: false }),
  );
  await app.init();
  // Consuming before the test starts, so closing the app never cuts off a
  // channel that is still being set up (an unhandled rejection).
  await app.get(EventConsumer).ready();
  await resetDatabase(app);
  return {
    app: app as INestApplication<App>,
    polis,
    bots,
    files,
    conversations,
    rooms,
    transcriber,
    staging,
  };
}

export type Client = ReturnType<typeof request.agent>;

const client = (app: INestApplication<App>, token: string): Client =>
  request.agent(app.getHttpServer()).set('authorization', `Bearer ${token}`);

/** A person in an organization, with these roles. */
export const asMember = async (
  app: INestApplication<App>,
  organizationId: string,
  roles: OrganizationRole[],
  options: { sub?: string; projectRoles?: Record<string, ProjectRole> } = {},
) =>
  client(
    app,
    await tokens.user({
      sub: options.sub ?? 'user-1',
      organizationId,
      roles,
      projectRoles: options.projectRoles,
    }),
  );
