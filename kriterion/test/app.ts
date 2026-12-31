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
import { configureKriterionApp } from '@kriterion/core';
import { EvaluationUsage } from '@kriterion/evaluations';
import { Judge } from '@kriterion/judgements';
import { TaskBriefs } from '@kriterion/suites';
import { PolisClient } from '@kriterion/tenancy';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';
import { FakeJudge } from './fake-judge.js';
import { FakePolis } from './fake-polis.js';
import { FakeTaskBriefs } from './fake-task-briefs.js';
import { FakeUsage } from './fake-usage.js';
import { tokens } from './tokens.js';

/**
 * The whole Kriterion app, configured as in server.ts, on an empty database,
 * with `polis` (a `FakePolis`, everything active unless a test says
 * otherwise) in place of Polis, and `judge` (a `FakeJudge`) and `usage`
 * (a `FakeUsage`) in place of Pylon.
 */
export async function createApp({
  polis = new FakePolis(),
  judge = new FakeJudge(),
  usage = new FakeUsage(),
  briefs = new FakeTaskBriefs(),
}: {
  polis?: FakePolis;
  judge?: FakeJudge;
  usage?: FakeUsage;
  briefs?: FakeTaskBriefs;
} = {}): Promise<{
  app: INestApplication<App>;
  polis: FakePolis;
  judge: FakeJudge;
  usage: FakeUsage;
  briefs: FakeTaskBriefs;
}> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(PolisClient)
    .useValue(polis)
    .overrideProvider(Judge)
    .useValue(judge)
    .overrideProvider(EvaluationUsage)
    .useValue(usage)
    .overrideProvider(TaskBriefs)
    .useValue(briefs)
    .overrideProvider(OrganizationFiles)
    .useValue(new CapturedOrganizationFiles())
    .compile();
  const app = configureKriterionApp(
    moduleRef.createNestApplication({ logger: false }),
  );
  await app.init();
  // The consumer's queues exist before a test publishes or closes the app.
  await app.get(EventConsumer).ready();
  await resetDatabase(app);
  return { app: app as INestApplication<App>, polis, judge, usage, briefs };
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

/** A platform service's own token (no organization), e.g. Hephaestus's. */
export const asPlatform = async (
  app: INestApplication<App>,
  scopes: string[],
) => client(app, await tokens.service('hephaestus', scopes));

/**
 * A task's token, as Hephaestus gets it from Pistis: the task's service
 * account, limited to its project, with the role its account has there.
 */
export const asTask = async (
  app: INestApplication<App>,
  task: {
    organizationId: string;
    projectId: string;
    taskId: string;
    role?: ProjectRole;
  },
) => {
  const token = await tokens.sign({
    sub: 'service-account-1',
    sub_type: 'service_account',
    org_id: task.organizationId,
    org_roles: ['member'],
    project_roles: { [task.projectId]: task.role ?? 'editor' },
    project_id: task.projectId,
    task_id: task.taskId,
    scope: 'api',
  });
  return { client: client(app, token), token };
};
