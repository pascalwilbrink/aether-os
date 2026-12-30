import type { INestApplication } from '@nestjs/common';
import { decodeJwt } from 'jose';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { TokenVerifier } from '@pistis/core';

import { createApp, memberAgent } from './app.js';
import { FakePolisDirectory } from './fake-polis-directory.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const OTHER_ORG = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e';
const PROJECT = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const TASK = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d';
const AUTOMATION = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60';
const EXCHANGE = 'urn:ietf:params:oauth:grant-type:token-exchange';

describe('Service accounts and token exchange (e2e)', () => {
  let polis: FakePolisDirectory;
  let app: INestApplication<App>;
  let admin: Awaited<ReturnType<typeof memberAgent>>;
  let base: string;

  beforeEach(async () => {
    polis = new FakePolisDirectory().addOrganization(ORG);
    app = await createApp(polis);
    admin = await memberAgent(app, ORG, ['admin']);
    base = `/v1/organizations/${ORG}/service-accounts`;
  });

  afterEach(async () => {
    await app.close();
  });

  const createAccount = async (name = 'Deploy bot') =>
    (
      await admin
        .post(base)
        .send({ name, description: 'Deploys on merge' })
        .expect(201)
    ).body as { id: string };

  const createKey = async (accountId: string, body: object = { name: 'CI' }) =>
    (await admin.post(`${base}/${accountId}/api-keys`).send(body).expect(201))
      .body as { id: string; key: string; prefix: string };

  const exchangeKey = (key: string) =>
    request(app.getHttpServer()).post('/oidc/token').type('form').send({
      grant_type: EXCHANGE,
      client_id: 'api-key',
      subject_token: key,
      subject_token_type: 'urn:aether-os:token-type:api-key',
    });

  const taskToken = (
    subject: string,
    extra: Record<string, string> = {},
    client: [string, string] = ['hephaestus', 'hephaestus-test-secret'],
  ) =>
    request(app.getHttpServer())
      .post('/oidc/token')
      .auth(...client)
      .type('form')
      .send({
        grant_type: EXCHANGE,
        subject_token: subject,
        subject_token_type: 'urn:aether-os:token-type:service-account',
        project_id: PROJECT,
        task_id: TASK,
        ...extra,
      });

  it('manages service accounts in the organization', async () => {
    const account = await createAccount();
    const res = await admin.get(`${base}/${account.id}`).expect(200);
    expect(res.body).toMatchObject({
      organizationId: ORG,
      name: 'Deploy bot',
      status: 'active',
      createdBy: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a00',
    });
    await admin.post(`${base}/${account.id}/disable`).expect(200);
    await admin.post(`${base}/${account.id}/disable`).expect(200);
    const enabled = await admin
      .post(`${base}/${account.id}/enable`)
      .expect(200);
    expect(enabled.body.status).toBe('active');

    // Members read; only admins (service-account:manage) change.
    const member = await memberAgent(app, ORG, ['member']);
    const list = await member.get(base).expect(200);
    expect(list.body.items).toHaveLength(1);
    await member.post(base).send({ name: 'x', description: '' }).expect(403);

    // Another organization's token can't see them.
    const other = await memberAgent(app, OTHER_ORG, ['owner']);
    await other
      .get(`/v1/organizations/${OTHER_ORG}/service-accounts/${account.id}`)
      .expect(404);
    await other.get(`${base}/${account.id}`).expect(404);
  });

  /** The organization events in the outbox, oldest first. */
  const organizationEvents = async () =>
    (
      await app.get(DataSource).query<
        {
          message: {
            eventType: string;
            aggregateId: string;
            aggregateVersion: number;
            organizationId: string | null;
            actor: { sub: string } | null;
            payload: Record<string, unknown>;
          };
        }[]
      >(`SELECT message FROM outbox WHERE message->>'organizationId' IS NOT NULL ORDER BY created_at, id`)
    ).map(({ message }) => message);

  it('publishes service accounts and API keys changing, for the audit log', async () => {
    const account = await createAccount();
    await admin.post(`${base}/${account.id}/disable`).expect(200);
    await admin.post(`${base}/${account.id}/disable`).expect(200);
    await admin.post(`${base}/${account.id}/enable`).expect(200);
    const key = await createKey(account.id, {
      name: 'CI',
      expiresAt: '2099-01-01T00:00:00.000Z',
    });
    await admin.delete(`${base}/${account.id}/api-keys/${key.id}`).expect(204);
    await admin.delete(`${base}/${account.id}/api-keys/${key.id}`).expect(404);

    const events = await organizationEvents();
    expect(
      events.map((event) => [
        event.eventType,
        event.aggregateId,
        event.aggregateVersion,
      ]),
    ).toEqual([
      ['service-account.created', account.id, 1],
      ['service-account.disabled', account.id, 2],
      ['service-account.enabled', account.id, 3],
      ['api-key.created', key.id, 1],
      ['api-key.revoked', key.id, 2],
    ]);
    for (const event of events) {
      expect(event.organizationId).toBe(ORG);
      expect(event.actor?.sub).toBe('0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a00');
    }
    expect(events[1].payload).toEqual({
      serviceAccountId: account.id,
      name: 'Deploy bot',
      status: 'disabled',
    });
    expect(events[4].payload).toEqual({
      apiKeyId: key.id,
      serviceAccountId: account.id,
      name: 'CI',
      prefix: key.prefix,
      expiresAt: '2099-01-01T00:00:00.000Z',
      projectId: null,
      agentIds: null,
    });
    // Never the key itself.
    expect(JSON.stringify(events)).not.toContain(key.key);
  });

  it('shows an API key once and keeps only its hash', async () => {
    const account = await createAccount();
    const key = await createKey(account.id);
    expect(key.key).toMatch(/^aos_[A-Za-z0-9_-]{43}$/);
    expect(key.key.startsWith(key.prefix)).toBe(true);

    const keys = await admin.get(`${base}/${account.id}/api-keys`).expect(200);
    expect(keys.body.items).toEqual([
      expect.objectContaining({
        id: key.id,
        prefix: key.prefix,
        lastUsedAt: null,
      }),
    ]);
    expect(JSON.stringify(keys.body)).not.toContain(key.key);
  });

  it('exchanges an API key for a token of the service account', async () => {
    const account = await createAccount();
    polis
      .addMember(account.id, ORG, ['member'])
      .grantProject(account.id, ORG, PROJECT, 'editor');
    const { key, id } = await createKey(account.id);

    const res = await exchangeKey(key).expect(200);
    expect(res.body).toMatchObject({
      token_type: 'Bearer',
      issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      expires_in: 600,
    });
    // What every service's guard makes of it (Krepis).
    await expect(
      app.get(TokenVerifier).verify(res.body.access_token),
    ).resolves.toMatchObject({
      sub: account.id,
      subType: 'service_account',
      organizationId: ORG,
      organizationRoles: ['member'],
      projectRoles: { [PROJECT]: 'editor' },
      projectId: null,
    });

    const keys = await admin.get(`${base}/${account.id}/api-keys`).expect(200);
    expect(keys.body.items[0]).toMatchObject({
      id,
      lastUsedAt: expect.any(String),
    });
  });

  it('refuses API keys that are wrong, revoked, expired, or of a disabled or removed account', async () => {
    const account = await createAccount();
    polis.addMember(account.id, ORG, ['member']);
    const { key, id } = await createKey(account.id);

    const wrong = await exchangeKey(`${key.slice(0, -1)}x`).expect(400);
    expect(wrong.body.error).toBe('invalid_grant');

    // Not a member any more: no token.
    polis.removeMember(account.id, ORG);
    expect((await exchangeKey(key).expect(400)).body.error).toBe(
      'invalid_grant',
    );
    polis.addMember(account.id, ORG, ['member']);

    // A suspended organization: no token.
    polis.addOrganization(ORG, 'suspended');
    await exchangeKey(key).expect(400);
    polis.addOrganization(ORG, 'active');

    await admin.post(`${base}/${account.id}/disable`).expect(200);
    await exchangeKey(key).expect(400);
    await admin.post(`${base}/${account.id}/enable`).expect(200);
    await exchangeKey(key).expect(200);

    await admin.delete(`${base}/${account.id}/api-keys/${id}`).expect(204);
    await exchangeKey(key).expect(400);

    const expired = await createKey(account.id, {
      name: 'old',
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    await exchangeKey(expired.key).expect(400);

    // A disabled account gets no new keys.
    await admin.post(`${base}/${account.id}/disable`).expect(200);
    const refused = await admin
      .post(`${base}/${account.id}/api-keys`)
      .send({ name: 'x' })
      .expect(409);
    expect(refused.body.code).toBe('SERVICE_ACCOUNT_DISABLED');
  });

  it('limits a key to a project and agents, and calls agents with its sessions (docs/agent-calls.md)', async () => {
    const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a2';
    const OTHER_AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a3';
    const SESSION = '0193a1b2-c3d4-7e5f-8a9b-0000000000b1';
    const OTHER_PROJECT = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';
    const account = await createAccount('Support desk');
    polis
      .addMember(account.id, ORG, ['member'])
      .grantProject(account.id, ORG, PROJECT, 'editor')
      .grantProject(account.id, ORG, OTHER_PROJECT, 'viewer');
    const scoped = await createKey(account.id, {
      name: 'Support desk',
      projectId: PROJECT,
      agentIds: [AGENT, AGENT],
    });
    expect(scoped).toMatchObject({ projectId: PROJECT, agentIds: [AGENT] });
    const keys = await admin.get(`${base}/${account.id}/api-keys`).expect(200);
    expect(keys.body.items[0]).toMatchObject({
      projectId: PROJECT,
      agentIds: [AGENT],
    });

    const token = (await exchangeKey(scoped.key).expect(200)).body
      .access_token as string;
    expect(decodeJwt(token)).toMatchObject({
      sub: account.id,
      project_id: PROJECT,
      agent_ids: [AGENT],
      api_key_id: scoped.id,
    });
    await expect(app.get(TokenVerifier).verify(token)).resolves.toMatchObject({
      projectId: PROJECT,
      agentIds: [AGENT],
    });

    const session = (subject: string, extra: Record<string, string> = {}) =>
      request(app.getHttpServer())
        .post('/oidc/token')
        .auth('hephaestus', 'hephaestus-test-secret')
        .type('form')
        .send({
          grant_type: EXCHANGE,
          subject_token: subject,
          subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
          project_id: PROJECT,
          session_id: SESSION,
          agent_id: AGENT,
          ...extra,
        });
    const res = await session(token).expect(200);
    expect(decodeJwt(res.body.access_token)).toMatchObject({
      sub: account.id,
      sub_type: 'service_account',
      org_id: ORG,
      project_id: PROJECT,
      session_id: SESSION,
      agent_id: AGENT,
      agent_ids: [AGENT],
      // The key's budget counts its sessions' calls (Pylon).
      api_key_id: scoped.id,
      act: { sub: 'hephaestus', sub_type: 'service' },
    });
    // Not another agent, nor another project, than the key's.
    expect(
      (await session(token, { agent_id: OTHER_AGENT }).expect(400)).body.error,
    ).toBe('invalid_target');
    expect(
      (await session(token, { project_id: OTHER_PROJECT }).expect(400)).body
        .error,
    ).toBe('invalid_target');
    // A session token can't be exchanged again.
    expect(
      (await session(res.body.access_token as string).expect(400)).body.error,
    ).toBe('invalid_grant');

    // An organization-wide key: any agent, but only where its role grants
    // agent:invoke (a viewer doesn't).
    const wide = (
      await exchangeKey((await createKey(account.id)).key).expect(200)
    ).body.access_token as string;
    await session(wide, { agent_id: OTHER_AGENT }).expect(200);
    expect(
      (await session(wide, { project_id: OTHER_PROJECT }).expect(400)).body
        .error,
    ).toBe('invalid_target');

    // A key for a project the account has no role in: no token.
    const elsewhere = await createKey(account.id, {
      name: 'x',
      projectId: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a62',
    });
    expect((await exchangeKey(elsewhere.key).expect(400)).body.error).toBe(
      'invalid_target',
    );

    // A disabled account's token no longer opens sessions.
    await admin.post(`${base}/${account.id}/disable`).expect(200);
    expect((await session(wide).expect(400)).body.error).toBe('invalid_grant');
  });

  it('issues Hephaestus task tokens, limited to the project and task', async () => {
    const account = await createAccount('Automation');
    polis
      .addMember(account.id, ORG, ['member'])
      .grantProject(account.id, ORG, PROJECT, 'editor');

    const res = await taskToken(account.id, { expires_in: '99999' }).expect(
      200,
    );
    expect(res.body.expires_in).toBe(3600);
    expect(decodeJwt(res.body.access_token)).toMatchObject({
      sub: account.id,
      sub_type: 'service_account',
      org_id: ORG,
      project_id: PROJECT,
      task_id: TASK,
      act: { sub: 'hephaestus', sub_type: 'service' },
    });
    await expect(
      app.get(TokenVerifier).verify(res.body.access_token),
    ).resolves.toMatchObject({
      projectId: PROJECT,
      taskId: TASK,
      actor: { sub: 'hephaestus' },
    });

    const short = await taskToken(account.id, { expires_in: '300' }).expect(
      200,
    );
    expect(short.body.expires_in).toBe(300);

    // Pylon's claims, when Hephaestus sends them (docs/pylon.md).
    const ids = {
      task_tree_id: '0193a1b2-c3d4-7e5f-8a9b-0000000000a1',
      agent_id: '0193a1b2-c3d4-7e5f-8a9b-0000000000a2',
      agent_version_id: '0193a1b2-c3d4-7e5f-8a9b-0000000000a3',
    };
    const withIds = await taskToken(account.id, ids).expect(200);
    expect(decodeJwt(withIds.body.access_token)).toMatchObject(ids);
    await expect(
      app.get(TokenVerifier).verify(withIds.body.access_token),
    ).resolves.toMatchObject({
      taskTreeId: ids.task_tree_id,
      agentId: ids.agent_id,
      agentVersionId: ids.agent_version_id,
    });
    const invalid = await taskToken(account.id, { agent_id: 'nope' }).expect(
      400,
    );
    expect(invalid.body.error).toBe('invalid_request');
  });

  const automationToken = (
    subject: string,
    extra: Record<string, string> = {},
    client: [string, string] = ['kairos', 'kairos-test-secret'],
  ) =>
    request(app.getHttpServer())
      .post('/oidc/token')
      .auth(...client)
      .type('form')
      .send({
        grant_type: EXCHANGE,
        subject_token: subject,
        subject_token_type: 'urn:aether-os:token-type:service-account',
        project_id: PROJECT,
        automation_id: AUTOMATION,
        ...extra,
      });

  it('issues Kairos automation tokens, acting for the automation in its project', async () => {
    const account = await createAccount('Automation: Triage');
    polis
      .addMember(account.id, ORG, ['member'])
      .grantProject(account.id, ORG, PROJECT, 'editor');

    const res = await automationToken(account.id, {
      expires_in: '3600',
    }).expect(200);
    // Five minutes at most: Kairos asks for one each time it acts.
    expect(res.body.expires_in).toBe(300);
    const claims = decodeJwt(res.body.access_token);
    expect(claims).toMatchObject({
      sub: account.id,
      sub_type: 'service_account',
      org_id: ORG,
      org_roles: ['member'],
      project_id: PROJECT,
      automation_id: AUTOMATION,
      act: { sub: 'kairos', sub_type: 'service' },
    });
    expect(claims).not.toHaveProperty('task_id');
    await expect(
      app.get(TokenVerifier).verify(res.body.access_token),
    ).resolves.toMatchObject({
      sub: account.id,
      projectId: PROJECT,
      taskId: null,
      actor: { sub: 'kairos' },
    });

    // Only Kairos: Hephaestus's task-token client gets none.
    const hephaestus = await automationToken(account.id, {}, [
      'hephaestus',
      'hephaestus-test-secret',
    ]).expect(400);
    expect(hephaestus.body.error).toBe('unauthorized_client');
    // Kairos gets no task tokens either.
    const task = await request(app.getHttpServer())
      .post('/oidc/token')
      .auth('kairos', 'kairos-test-secret')
      .type('form')
      .send({
        grant_type: EXCHANGE,
        subject_token: account.id,
        subject_token_type: 'urn:aether-os:token-type:service-account',
        project_id: PROJECT,
        task_id: TASK,
      })
      .expect(400);
    expect(task.body.error).toBe('unauthorized_client');

    // Its project and automation, and nothing of a task's.
    for (const extra of [
      { automation_id: 'nope' },
      { project_id: '' },
      { task_id: TASK },
    ]) {
      expect(
        (await automationToken(account.id, extra).expect(400)).body.error,
      ).toBe('invalid_request');
    }

    // A role in the project, an enabled account.
    const elsewhere = await automationToken(account.id, {
      project_id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61',
    }).expect(400);
    expect(elsewhere.body.error).toBe('invalid_target');
    await admin.post(`${base}/${account.id}/disable`).expect(200);
    expect((await automationToken(account.id).expect(400)).body.error).toBe(
      'invalid_grant',
    );
  });

  it('refuses task tokens to other clients, and for projects without a role', async () => {
    const account = await createAccount();
    polis.addMember(account.id, ORG, ['member']);

    // No role in the project.
    expect((await taskToken(account.id).expect(400)).body.error).toBe(
      'invalid_target',
    );

    polis.grantProject(account.id, ORG, PROJECT, 'viewer');
    await taskToken(account.id).expect(200);

    // Only clients allowed to (Hephaestus); not the operator, not api-key.
    const operator = await taskToken(account.id, {}, [
      'operator',
      'operator-test-secret',
    ]);
    expect([400, 401]).toContain(operator.status);
    const viaApiKeyClient = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: EXCHANGE,
        client_id: 'api-key',
        subject_token: account.id,
        subject_token_type: 'urn:aether-os:token-type:service-account',
        project_id: PROJECT,
        task_id: TASK,
      });
    expect(viaApiKeyClient.status).toBe(400);
    expect(viaApiKeyClient.body.error).toBe('unauthorized_client');

    // Hephaestus can't exchange an API key, and needs a project and task.
    const { key } = await createKey(account.id);
    const apiKeyViaHephaestus = await request(app.getHttpServer())
      .post('/oidc/token')
      .auth('hephaestus', 'hephaestus-test-secret')
      .type('form')
      .send({
        grant_type: EXCHANGE,
        subject_token: key,
        subject_token_type: 'urn:aether-os:token-type:api-key',
      });
    expect(apiKeyViaHephaestus.body.error).toBe('unauthorized_client');
    expect(
      (await taskToken(account.id, { project_id: 'nope' }).expect(400)).body
        .error,
    ).toBe('invalid_request');

    // Unknown or disabled service accounts.
    await taskToken('0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4aff').expect(400);
    await admin.post(`${base}/${account.id}/disable`).expect(200);
    expect((await taskToken(account.id).expect(400)).body.error).toBe(
      'invalid_grant',
    );
  });
});
