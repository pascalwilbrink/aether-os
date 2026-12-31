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
import { configureHttpApp, SecretStore } from '@proxenos/core';
import { PolisClient } from '@proxenos/tenancy';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';
import { FakePolis } from './fake-polis.js';
import { recall } from './fake-recall.js';
import { github } from './github.js';
import { tokens } from './tokens.js';

export const WEBHOOK_SECRET = 'webhook-secret';

/**
 * OpenBao in memory: the GitHub App's secrets, and what Proxenos writes
 * (organizations' Recall.ai keys).
 */
export class FakeSecretStore extends SecretStore {
  readonly written = new Map<string, Record<string, unknown>>();

  read(path: string): Promise<Record<string, unknown> | null> {
    if (path === 'platform/github-app') {
      return Promise.resolve({
        privateKey: github.keys.privateKey,
        clientSecret: 'client-secret',
        webhookSecret: WEBHOOK_SECRET,
      });
    }
    return Promise.resolve(this.written.get(path) ?? null);
  }

  write(path: string, data: Record<string, unknown>): Promise<void> {
    this.written.set(path, data);
    return Promise.resolve();
  }

  delete(path: string): Promise<void> {
    this.written.delete(path);
    return Promise.resolve();
  }
  list(folder: string): Promise<string[]> {
    const prefix = folder.endsWith('/') ? folder : `${folder}/`;
    const names = new Set<string>();
    for (const path of this.written.keys()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      names.add(slash === -1 ? rest : rest.slice(0, slash + 1));
    }
    return Promise.resolve([...names]);
  }
}

/** The whole Proxenos app, configured as in main.ts, on an empty database. */
export async function createApp(): Promise<{
  app: INestApplication<App>;
  polis: FakePolis;
  secrets: FakeSecretStore;
}> {
  const polis = new FakePolis();
  const secrets = new FakeSecretStore();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PolisClient)
    .useValue(polis)
    .overrideProvider(SecretStore)
    .useValue(secrets)
    .overrideProvider(OrganizationFiles)
    .useValue(new CapturedOrganizationFiles())
    .compile();
  const app = configureHttpApp(
    moduleRef.createNestApplication({ logger: false, rawBody: true }),
  );
  await app.init();
  // The consumer's queues exist before a test publishes or closes the app.
  await app.get(EventConsumer).ready();
  await resetDatabase(app);
  github.reset();
  recall.reset();
  return { app: app as INestApplication<App>, polis, secrets };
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

/** A platform service with its own token (no organization), e.g. Kairos. */
export const asPlatform = async (
  app: INestApplication<App>,
  scopes: string[],
  service = 'kairos',
) => client(app, await tokens.service(service, scopes));

/** A task token, as Pistis exchanges it for Hephaestus (docs/identity.md). */
export const asTask = async (
  app: INestApplication<App>,
  organizationId: string,
  projectId: string,
  role: ProjectRole = 'editor',
) =>
  client(
    app,
    await tokens.sign({
      sub: 'service-account-1',
      sub_type: 'service_account',
      org_id: organizationId,
      org_roles: ['member'],
      project_roles: { [projectId]: role },
      project_id: projectId,
      task_id: '0193a1b2-c3d4-7e5f-8a9b-00000000aaaa',
      act: { sub: 'hephaestus', sub_type: 'service' },
      scope: 'api',
    }),
  );
