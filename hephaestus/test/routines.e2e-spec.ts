import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, SecretStore, type DomainEvent } from '@hephaestus/core';
import { PolicyChecks } from '@hephaestus/policies';
import type { TaskResponse } from '@hephaestus/tasks';
import {
  FileStore,
  FileStoreError,
  type FetchedFile,
  type StoredFile,
  GitHubBranches,
  RepositoryTokens,
  RoutineAgentRuntime,
  RoutineApi,
  RoutineCredentials,
  RoutineRunsService,
  RUNNER_OPTIONS,
  SandboxProvisioner,
  TaskRunner,
  TaskTokens,
} from '@hephaestus/runner';

import { publishedAgent } from './agora.js';
import { createApp } from './app.js';
import { asMember, type Client } from './auth.js';
import { FakeSecretStore } from './fake-models.js';
import type { FakePolis } from './fake-polis.js';
import {
  FakeSandboxProvisioner,
  FakeTaskTokens,
  testRunnerOptions,
} from './fake-runner.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';
const OWNER = 'user-1';
const CALLBACK = 'http://hephaestus.test/';
const INPUT_FILE = '0193a1b2-c3d4-7e5f-8a9b-0000000000f1';

/** Loculus as a routine's downloads see it: one file, and fresh links. */
class FakeInputFiles extends FileStore {
  readonly available = true;
  links = 0;
  store(): Promise<StoredFile> {
    throw new Error('not used');
  }
  fetch(): Promise<FetchedFile> {
    throw new Error('a routine gets no copies');
  }
  describe(_task: TaskResponse, _token: string, fileId: string) {
    return fileId === INPUT_FILE
      ? Promise.resolve({
          fileId,
          fileName: 'brief.md',
          contentType: 'text/markdown',
          sizeBytes: 42,
        })
      : Promise.reject(new FileStoreError(`File ${fileId} not found`));
  }
  downloadUrl(_task: TaskResponse, _token: string, fileId: string) {
    this.links += 1;
    return Promise.resolve(
      `https://storage.test/${fileId}?signature=${this.links}`,
    );
  }
}

/** Anthropic's API, recording what it was asked to start. */
class FakeRoutineApi extends RoutineApi {
  fired: { routineId: string; token: string; text: string }[] = [];

  fire(routineId: string, token: string, text: string) {
    this.fired.push({ routineId, token, text });
    const n = this.fired.length;
    return Promise.resolve({
      sessionId: `session_${n}`,
      sessionUrl: `https://claude.ai/code/session_${n}`,
    });
  }
}

/** The owner's token, as OpenBao would give it. */
class FakeRoutineCredentials {
  tokenFor() {
    return Promise.resolve('sk-ant-oat-test');
  }
}

/** The routine version of an agent, its owner `user-1`. */
const routineVersion = {
  instructions: 'Work on the task.',
  model: { provider: 'anthropic', model: 'claude' },
  capabilities: [],
  tools: [],
  skills: [],
  runtime: {
    provider: 'claude-code',
    executionMode: 'coding' as const,
    sandboxRequired: false,
    engine: 'routine' as const,
    routine: { routineId: 'trig_abc', ownerUserId: OWNER },
  },
};

describe('Claude Code routines (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let api: FakeRoutineApi;
  let sandboxes: FakeSandboxProvisioner;
  let secrets: FakeSecretStore;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let agentId: string;
  let base: string;

  beforeEach(async () => {
    api = new FakeRoutineApi();
    sandboxes = new FakeSandboxProvisioner();
    secrets = new FakeSecretStore();
    ({ app, polis } = await createApp((builder) =>
      builder
        .overrideProvider(SecretStore)
        .useValue(secrets)
        .overrideProvider(RUNNER_OPTIONS)
        .useValue(testRunnerOptions())
        .overrideProvider(TaskTokens)
        .useValue(new FakeTaskTokens())
        .overrideProvider(SandboxProvisioner)
        .useValue(sandboxes)
        .overrideProvider(FileStore)
        .useValue(new FakeInputFiles())
        .overrideProvider(RoutineAgentRuntime)
        .useFactory({
          inject: [RoutineRunsService, PolicyChecks],
          factory: (runs: RoutineRunsService, policies: PolicyChecks) =>
            new RoutineAgentRuntime(
              runs,
              new FakeRoutineCredentials() as unknown as RoutineCredentials,
              api,
              // No repository in these tasks: neither is asked.
              {} as RepositoryTokens,
              {} as GitHubBranches,
              policies,
              {
                callbackUrl: CALLBACK,
                branchPollMs: 60_000,
                statePollMs: 20,
                maxStartsPerHour: 30,
              },
            ),
        }),
    ));
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner'], {}, OWNER);
    ({ agentId } = await publishedAgent(app, orgId, routineVersion));
    base = `/v1/organizations/${orgId}/projects/${projectId}/tasks`;
  });

  afterEach(async () => {
    await app.close();
  });

  const brief = (extra: Record<string, unknown> = {}) => ({
    title: 'Fix the login page',
    description: 'The button is misaligned.',
    agentId,
    serviceAccountId: SERVICE_ACCOUNT,
    ...extra,
  });

  /** A `task.create` command as Kairos sends it, through the inbox. */
  const command = (payload: Record<string, unknown>): DomainEvent => ({
    eventId: uuidv7(),
    eventType: 'task.create',
    schemaVersion: 1,
    aggregateId: uuidv7(),
    aggregateVersion: 1,
    occurredAt: new Date(),
    organizationId: orgId,
    projectId,
    actor: { sub: 'kairos', sub_type: 'service' },
    payload: { automationId: null, ...payload },
  });
  const deliver = (event: DomainEvent) =>
    app.get(EventInbox).receive('commands', event);
  const rejections = async () =>
    (
      (await app
        .get(DataSource)
        .query(
          `SELECT message->'payload' AS payload FROM outbox WHERE routing_key = 'task.create-rejected' ORDER BY created_at`,
        )) as { payload: { code: string } }[]
    ).map((row) => row.payload.code);

  it("keeps a person's routine tokens, and deletes them when their account is erased", async () => {
    const tokens = `/v1/organizations/${orgId}/routine-credentials`;
    await owner
      .put(`${tokens}/trig_abc`)
      .send({ token: 'sk-ant-oat-one1' })
      .expect(200);
    await owner
      .put(`${tokens}/trig_def`)
      .send({ token: 'sk-ant-oat-two2' })
      .expect(200);
    const other = await asMember(app, orgId, ['member'], {}, 'user-2');
    await other
      .put(`${tokens}/trig_abc`)
      .send({ token: 'sk-ant-oat-own3' })
      .expect(200);
    expect(
      (await owner.get(`${tokens}/trig_abc`).expect(200)).body,
    ).toMatchObject({ configured: true, hint: '…one1' });

    const erase = (userId: string) =>
      app.get(EventInbox).receive('pistis', {
        eventId: uuidv7(),
        eventType: 'user.deleted',
        schemaVersion: 1,
        aggregateId: uuidv7(),
        aggregateVersion: 3,
        occurredAt: new Date(),
        organizationId: null,
        projectId: null,
        actor: null,
        payload: { userId },
      });
    await erase(OWNER);

    expect([...secrets.secrets.keys()]).toEqual([
      'users/user-2/claude-routines/trig_abc',
    ]);
    expect(
      (await owner.get(`${tokens}/trig_abc`).expect(200)).body,
    ).toMatchObject({ configured: false });
    // Delivered again, or for someone with none: nothing to do.
    await erase(OWNER);
    await erase('user-3');
    expect(secrets.secrets.size).toBe(1);
  });

  describe('who may use it', () => {
    it("runs only its owner's work, or work asked for on their behalf", async () => {
      await owner
        .post(base)
        .set('idempotency-key', 'owners')
        .send(brief())
        .expect(201);

      const colleague = await asMember(app, orgId, ['owner'], {}, 'user-2');
      const refused = await colleague
        .post(base)
        .set('idempotency-key', 'colleagues')
        .send(brief())
        .expect(409);
      expect(refused.body.code).toBe('AGENT_ROUTINE_NOT_OWNER');

      // Only a platform service asks on someone's behalf.
      await colleague
        .post(base)
        .set('idempotency-key', 'pretending')
        .send(brief({ onBehalfOf: OWNER }))
        .expect(403);

      // An automation the owner made.
      await deliver(command({ task: brief({ onBehalfOf: OWNER }) }));
      // One someone else made.
      await deliver(command({ task: brief({ onBehalfOf: 'user-2' }) }));
      // None.
      await deliver(command({ task: brief() }));
      expect(await rejections()).toEqual([
        'AGENT_ROUTINE_NOT_OWNER',
        'AGENT_ROUTINE_NOT_OWNER',
      ]);

      const tasks = (await owner.get(base).expect(200)).body.items as {
        requestedBy: string;
        onBehalfOf: string | null;
      }[];
      expect(
        tasks.map(({ requestedBy, onBehalfOf }) => ({
          requestedBy,
          onBehalfOf,
        })),
      ).toEqual(
        expect.arrayContaining([
          { requestedBy: OWNER, onBehalfOf: null },
          { requestedBy: 'kairos', onBehalfOf: OWNER },
        ]),
      );
      expect(tasks).toHaveLength(2);
    });
  });

  describe('a run', () => {
    /** Waits until the routine was started `count` times; its report's address and token. */
    async function firedTimes(count: number) {
      for (let i = 0; i < 200 && api.fired.length < count; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const text = api.fired.at(-1)?.text ?? '';
      const [, url, token] =
        /curl -sS -X POST '([^']+)' -H 'Authorization: Bearer ([^']+)'/.exec(
          text,
        ) ?? [];
      return { text, path: new URL(url).pathname, token };
    }

    const report = (path: string, token: string, summary: string) =>
      request(app.getHttpServer())
        .post(path)
        .set('authorization', `Bearer ${token}`)
        .send({ outcome: 'completed', summary })
        .expect(204);

    it("runs its command checks in a sandbox of Hephaestus's, sending failures back to the routine", async () => {
      sandboxes.commands.set('pnpm test', [{ exitCode: 1 }, { exitCode: 0 }]);
      const taskId = (
        await owner
          .post(base)
          .set('idempotency-key', 'checked')
          .send(
            brief({
              acceptanceCriteria: [
                {
                  key: 'tests',
                  description: 'The tests pass',
                  check: { type: 'command', command: 'pnpm test' },
                },
              ],
            }),
          )
          .expect(201)
      ).body.id as string;
      const runner = app.get(TaskRunner);
      await runner.tick();
      const draining = runner.drain();

      const first = await firedTimes(1);
      await report(first.path, first.token, 'First try.');
      const second = await firedTimes(2);
      expect(second.text).toContain('pnpm test');
      await report(second.path, second.token, 'Fixed the tests.');
      await draining;

      expect(
        (await owner.get(`${base}/${taskId}`).expect(200)).body.status,
      ).toBe('succeeded');
      expect(sandboxes.ran).toEqual(['pnpm test', 'pnpm test']);
      // A checks sandbox per round, each released.
      expect(
        sandboxes.releases.filter((release) => release.purpose === 'checks'),
      ).toHaveLength(2);
      const [execution] = (
        await owner.get(`${base}/${taskId}/executions`).expect(200)
      ).body.items;
      expect(
        (execution.routineRuns as { round: number }[]).map((r) => r.round),
      ).toEqual([1, 2]);
    });

    /** Runs the task until the routine was started; returns its report's address and token. */
    async function started(runner: TaskRunner) {
      await runner.tick();
      const draining = runner.drain();
      for (let i = 0; i < 200 && api.fired.length === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const text = api.fired.at(-1)?.text ?? '';
      const [, url, token] =
        /curl -sS -X POST '([^']+)' -H 'Authorization: Bearer ([^']+)'/.exec(
          text,
        ) ?? [];
      return {
        draining,
        path: new URL(url).pathname,
        token,
      };
    }

    it('gives the routine its input files to download until it reports', async () => {
      await owner
        .post(base)
        .set('idempotency-key', 'with-file')
        .send(brief({ inputFiles: [{ fileId: INPUT_FILE }] }))
        .expect(201);
      const runner = app.get(TaskRunner);
      const { draining, path, token } = await started(runner);
      const text = api.fired[0]!.text;
      expect(text).toContain('## Input files');
      const input = path.replace(/\/report$/, `/inputs/${INPUT_FILE}`);
      expect(text).toContain(
        `curl -sSLf -H 'Authorization: Bearer ${token}' -o 'brief.md' '${new URL(input, CALLBACK).toString()}'`,
      );

      const server = app.getHttpServer();
      const first = await request(server)
        .get(input)
        .set('authorization', `Bearer ${token}`)
        .expect(302);
      expect(first.headers.location).toBe(
        `https://storage.test/${INPUT_FILE}?signature=1`,
      );
      // A fresh link each time.
      expect(
        (
          await request(server)
            .get(input)
            .set('authorization', `Bearer ${token}`)
            .expect(302)
        ).headers.location,
      ).toBe(`https://storage.test/${INPUT_FILE}?signature=2`);
      await request(server)
        .get(input)
        .set('authorization', 'Bearer not-the-token')
        .expect(401);
      await request(server)
        .get(path.replace(/\/report$/, `/inputs/${uuidv7()}`))
        .set('authorization', `Bearer ${token}`)
        .expect(404);

      await report(path, token, 'Read it.');
      await draining;
      // Once it reported, its links are closed.
      expect(
        (
          await request(server)
            .get(input)
            .set('authorization', `Bearer ${token}`)
            .expect(409)
        ).body.code,
      ).toBe('ROUTINE_RUN_CLOSED');
    });

    it('starts the routine, takes its report through the callback and shows its session', async () => {
      const taskId = (
        await owner
          .post(base)
          .set('idempotency-key', 'run')
          .send(brief())
          .expect(201)
      ).body.id as string;
      const runner = app.get(TaskRunner);
      const { draining, path, token } = await started(runner);
      expect(api.fired[0]).toMatchObject({
        routineId: 'trig_abc',
        token: 'sk-ant-oat-test',
      });
      expect(path).toMatch(/^\/v1\/routine-runs\/[0-9a-f-]+\/report$/);

      // Anyone without the run's token is refused.
      await request(app.getHttpServer())
        .post(path)
        .set('authorization', 'Bearer not-the-token')
        .send({ outcome: 'completed', summary: 'Done.' })
        .expect(401);

      await request(app.getHttpServer())
        .post(path)
        .set('authorization', `Bearer ${token}`)
        .send({
          outcome: 'completed',
          summary: 'Aligned the button.',
          artifacts: [
            {
              kind: 'text',
              title: 'Notes',
              content: 'Flexbox.',
              primary: true,
            },
          ],
        })
        .expect(204);
      await draining;

      const task = (await owner.get(`${base}/${taskId}`).expect(200)).body;
      expect(task.status).toBe('succeeded');
      const artifacts = (
        await owner.get(`${base}/${taskId}/artifacts`).expect(200)
      ).body.items as { kind: string; title: string; primary: boolean }[];
      expect(artifacts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'text',
            title: 'Notes',
            primary: true,
          }),
        ]),
      );
      const [execution] = (
        await owner.get(`${base}/${taskId}/executions`).expect(200)
      ).body.items;
      expect(execution.routineRuns).toEqual([
        expect.objectContaining({
          round: 1,
          status: 'reported',
          sessionUrl: 'https://claude.ai/code/session_1',
        }),
      ]);

      // A run takes one report.
      const closed = await request(app.getHttpServer())
        .post(path)
        .set('authorization', `Bearer ${token}`)
        .send({ outcome: 'completed', summary: 'Again.' })
        .expect(409);
      expect(closed.body.code).toBe('ROUTINE_RUN_CLOSED');
    });
  });
});
