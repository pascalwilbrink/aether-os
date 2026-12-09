import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { asMember, asPlatform, createApp } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const denyShell = {
  path: 'tool_call.rego',
  content: `package policy.tool_call

default decision := {"decision": "allow"}

decision := {"decision": "deny", "reason": "No shell."} if {
	input.tool_name in data.policy.params.denied
}
`,
};

const denyShellTest = {
  path: 'tool_call_test.rego',
  content: `package policy.tool_call_test

import data.policy.tool_call

test_shell_denied if {
	tool_call.decision.decision == "deny" with input as {"tool_name": "shell"}
		with data.policy.params.denied as ["shell"]
}
`,
};

describe('Policy sets (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  const organizationId = uuidv7();
  const projectId = uuidv7();
  const base = `/v1/organizations/${organizationId}/policy-sets`;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  const asAdmin = () => asMember(app, organizationId, ['admin']);

  async function createSet(body: Record<string, unknown> = {}) {
    const admin = await asAdmin();
    const response = await admin
      .post(base)
      .send({ name: 'Guardrails', scope: 'organization', ...body })
      .expect(201);
    return response.body as { id: string; version: number };
  }

  async function createVersion(
    setId: string,
    body: Record<string, unknown> = {
      modules: [denyShell, denyShellTest],
      params: { denied: ['shell'] },
    },
  ) {
    const admin = await asAdmin();
    const response = await admin
      .post(`${base}/${setId}/versions`)
      .send(body)
      .expect(201);
    return response.body as { id: string; version: number; status: string };
  }

  it('creates, lists and reads organization sets', async () => {
    const admin = await asAdmin();
    const created = await admin
      .post(base)
      .send({ name: 'Guardrails', scope: 'organization' })
      .expect(201);
    expect(created.headers.location).toBe(`${base}/${created.body.id}`);
    expect(created.body).toMatchObject({
      organizationId,
      scope: 'organization',
      projectId: null,
      name: 'Guardrails',
      description: '',
      status: 'active',
      publishedVersionId: null,
      createdBy: 'user-1',
    });

    const viewer = await asMember(app, organizationId, ['viewer']);
    const list = await viewer.get(base).expect(200);
    expect(list.body.items.map((set: { id: string }) => set.id)).toEqual([
      created.body.id,
    ]);
    await viewer.get(`${base}/${created.body.id}`).expect(200);
    await viewer.get(`/v1/organizations/${uuidv7()}/policy-sets`).expect(404);
  });

  it('needs org:policy:write to change organization and agent sets', async () => {
    const member = await asMember(app, organizationId, ['member']);
    await member.post(base).send({ name: 'Mine', scope: 'agent' }).expect(403);
    const set = await createSet({ scope: 'agent' });
    await member
      .put(`${base}/${set.id}`)
      .send({ name: 'Renamed', description: '' })
      .expect(403);
    await member
      .post(`${base}/${set.id}/versions`)
      .send({ modules: [denyShell] })
      .expect(403);
  });

  it('keeps project sets to their project', async () => {
    const admin = await asAdmin();
    await admin.post(base).send({ name: 'P', scope: 'project' }).expect(400);
    await admin
      .post(base)
      .send({ name: 'O', scope: 'organization', projectId })
      .expect(400);
    const set = await createSet({ scope: 'project', projectId });

    // The organization's lists hold organization and agent sets only.
    expect((await admin.get(base).expect(200)).body.items).toEqual([]);
    const projectList = await admin.get(base).query({ projectId }).expect(200);
    expect(projectList.body.items).toHaveLength(1);

    // A member without a role in the project doesn't see it; one with a
    // role reads it; only project admins (the organization's owners and
    // admins) change it.
    const outsider = await asMember(app, organizationId, ['member']);
    await outsider.get(`${base}/${set.id}`).expect(404);
    await outsider.get(base).query({ projectId }).expect(404);
    const approver = await asMember(app, organizationId, ['member'], {
      [projectId]: 'approver',
    });
    await approver.get(`${base}/${set.id}`).expect(200);
    await approver
      .post(`${base}/${set.id}/versions`)
      .send({ modules: [denyShell] })
      .expect(403);
    await admin
      .post(`${base}/${set.id}/versions`)
      .send({ modules: [denyShell] })
      .expect(201);

    polis.archived.add(projectId);
    const refused = await admin
      .put(`${base}/${set.id}`)
      .send({ name: 'Renamed', description: '' })
      .expect(409);
    expect(refused.body.code).toBe('PROJECT_ARCHIVED');
  });

  it('refuses writes in a suspended organization', async () => {
    const set = await createSet();
    polis.suspended.add(organizationId);
    const admin = await asAdmin();
    const refused = await admin
      .post(`${base}/${set.id}/versions`)
      .send({ modules: [denyShell] })
      .expect(409);
    expect(refused.body.code).toBe('ORGANIZATION_SUSPENDED');
    // Reads still work.
    await admin.get(`${base}/${set.id}`).expect(200);
  });

  it('numbers versions, changes drafts only, and validates their content', async () => {
    const set = await createSet();
    const admin = await asAdmin();
    const first = await createVersion(set.id);
    const second = await createVersion(set.id, { modules: [denyShell] });
    expect([first.version, second.version]).toEqual([1, 2]);
    expect(second).toMatchObject({ status: 'draft', params: {} });

    const list = await admin.get(`${base}/${set.id}/versions`).expect(200);
    expect(list.body.items.map((v: { version: number }) => v.version)).toEqual([
      2, 1,
    ]);

    const read = await admin
      .get(`${base}/${set.id}/versions/${first.id}`)
      .expect(200);
    expect(read.headers.etag).toBe('"1"');
    const edited = await admin
      .put(`${base}/${set.id}/versions/${first.id}`)
      .set('If-Match', read.headers.etag)
      .send({ modules: [denyShell], params: { denied: ['rm'] } })
      .expect(200);
    expect(edited.headers.etag).toBe('"2"');
    // An edit from the draft as it was before: refused.
    const stale = await admin
      .put(`${base}/${set.id}/versions/${first.id}`)
      .set('If-Match', read.headers.etag)
      .send({ modules: [denyShell], params: {} })
      .expect(412);
    expect(stale.body.code).toBe('VERSION_MISMATCH');
    // The set's own version is its ETag too.
    const setRead = await admin.get(`${base}/${set.id}`).expect(200);
    expect(setRead.headers.etag).toBe(`"${setRead.body.version}"`);
    await admin
      .put(`${base}/${set.id}`)
      .set('If-Match', `"${setRead.body.version + 1}"`)
      .send({ name: 'Renamed', description: '' })
      .expect(412);

    // Duplicate paths, only tests, a path leaving its directory.
    await admin
      .post(`${base}/${set.id}/versions`)
      .send({ modules: [denyShell, denyShell] })
      .expect(400);
    await admin
      .post(`${base}/${set.id}/versions`)
      .send({ modules: [denyShellTest] })
      .expect(400);
    await admin
      .post(`${base}/${set.id}/versions`)
      .send({ modules: [{ path: '../x.rego', content: 'package policy' }] })
      .expect(400);
  });

  it('checks a version without publishing it', async () => {
    const set = await createSet();
    const admin = await asAdmin();
    const good = await createVersion(set.id);
    const checked = await admin
      .post(`${base}/${set.id}/versions/${good.id}/check`)
      .expect(200);
    expect(checked.body).toEqual({ passed: true, problems: [] });

    const bad = await createVersion(set.id, {
      modules: [
        {
          path: 'a.rego',
          content:
            'package aether.aps.tool_call\n\ndecision := {"decision": "allow"}\n',
        },
      ],
    });
    const refused = await admin
      .post(`${base}/${set.id}/versions/${bad.id}/check`)
      .expect(200);
    expect(refused.body.passed).toBe(false);
    expect(refused.body.problems[0]).toMatchObject({
      stage: 'rules',
      path: 'a.rego',
    });
    expect(
      (await admin.get(`${base}/${set.id}/versions/${bad.id}`).expect(200)).body
        .status,
    ).toBe('draft');
  });

  it('publishes a version that passes, deprecating the one before', async () => {
    const set = await createSet();
    const admin = await asAdmin();
    const first = await createVersion(set.id);
    const second = await createVersion(set.id);

    const published = await admin
      .post(`${base}/${set.id}/versions/${first.id}/publish`)
      .expect(200);
    expect(published.body).toMatchObject({ status: 'published' });
    expect(published.body.publishedAt).not.toBeNull();
    // Again: unchanged.
    await admin
      .post(`${base}/${set.id}/versions/${first.id}/publish`)
      .expect(200);
    // A published version doesn't change.
    const frozen = await admin
      .put(`${base}/${set.id}/versions/${first.id}`)
      .send({ modules: [denyShell] })
      .expect(409);
    expect(frozen.body.code).toBe('POLICY_SET_VERSION_NOT_DRAFT');

    await admin
      .post(`${base}/${set.id}/versions/${second.id}/publish`)
      .expect(200);
    const firstNow = await admin
      .get(`${base}/${set.id}/versions/${first.id}`)
      .expect(200);
    expect(firstNow.body.status).toBe('deprecated');
    const setNow = await admin.get(`${base}/${set.id}`).expect(200);
    expect(setNow.body.publishedVersionId).toBe(second.id);

    // A deprecated version isn't published again; a draft isn't deprecated.
    const again = await admin
      .post(`${base}/${set.id}/versions/${first.id}/publish`)
      .expect(409);
    expect(again.body.code).toBe('POLICY_SET_VERSION_INVALID_TRANSITION');

    const events = (await outboxEvents(app)).map((event) => [
      event.eventType,
      event.aggregateVersion,
    ]);
    expect(events).toEqual([
      ['policy-set.created', 1],
      ['policy-set-version.created', 2],
      ['policy-set-version.created', 3],
      ['policy-set-version.published', 4],
      ['policy-set-version.published', 5],
      ['policy-set-version.deprecated', 6],
    ]);
    const publishedEvent = (await outboxEvents(app)).find(
      (event) =>
        event.eventType === 'policy-set-version.published' &&
        event.aggregateVersion === 5,
    );
    expect(publishedEvent?.payload).toEqual({
      policySetId: set.id,
      policySetVersionId: second.id,
      version: 2,
      scope: 'organization',
      previousVersionId: first.id,
    });
  });

  it('refuses to publish a version that fails its checks', async () => {
    const set = await createSet();
    const admin = await asAdmin();
    const failing = await createVersion(set.id, {
      modules: [
        denyShell,
        {
          path: 'tool_call_test.rego',
          content: denyShellTest.content.replace('"deny"', '"allow"'),
        },
      ],
    });
    const refused = await admin
      .post(`${base}/${set.id}/versions/${failing.id}/publish`)
      .expect(422);
    expect(refused.body).toMatchObject({
      code: 'POLICY_CHECK_FAILED',
      problems: [
        expect.objectContaining({
          stage: 'test',
          path: 'tool_call_test.rego',
        }),
      ],
    });
    const now = await admin
      .get(`${base}/${set.id}/versions/${failing.id}`)
      .expect(200);
    expect(now.body.status).toBe('draft');
  });

  it('deprecates the published version, and archives sets for good', async () => {
    const set = await createSet();
    const admin = await asAdmin();
    const version = await createVersion(set.id);
    await admin
      .post(`${base}/${set.id}/versions/${version.id}/deprecate`)
      .expect(409);
    await admin
      .post(`${base}/${set.id}/versions/${version.id}/publish`)
      .expect(200);
    await admin
      .post(`${base}/${set.id}/versions/${version.id}/deprecate`)
      .expect(200);
    expect(
      (await admin.get(`${base}/${set.id}`).expect(200)).body
        .publishedVersionId,
    ).toBeNull();

    const archived = await admin.post(`${base}/${set.id}/archive`).expect(200);
    expect(archived.body.status).toBe('archived');
    await admin.post(`${base}/${set.id}/archive`).expect(200);
    const refused = await admin
      .post(`${base}/${set.id}/versions`)
      .send({ modules: [denyShell] })
      .expect(409);
    expect(refused.body.code).toBe('POLICY_SET_ARCHIVED');
  });

  it('tells Agora whether an agent version may pin a version', async () => {
    const admin = await asAdmin();
    const agora = await asPlatform(app, ['platform:read']);
    const checks = `/v1/organizations/${organizationId}/policy-pin-checks`;
    const refusal = async (
      policySetVersionId: string,
      org = organizationId,
    ) => {
      const res = await agora
        .post(`/v1/organizations/${org}/policy-pin-checks`)
        .send({ policySetVersionId })
        .expect(409);
      return res.body.code as string;
    };

    const agentSet = await createSet({ scope: 'agent' });
    const version = await createVersion(agentSet.id);
    // A draft isn't pinnable; nor is a version that doesn't exist.
    expect(await refusal(version.id)).toBe('POLICY_SET_VERSION_NOT_PINNABLE');
    expect(await refusal(uuidv7())).toBe('POLICY_SET_VERSION_NOT_PINNABLE');

    await admin
      .post(`${base}/${agentSet.id}/versions/${version.id}/publish`)
      .expect(200);
    await agora
      .post(checks)
      .send({ policySetVersionId: version.id })
      .expect(204);
    // Another organization can't pin it.
    expect(await refusal(version.id, uuidv7())).toBe(
      'POLICY_SET_VERSION_NOT_PINNABLE',
    );
    // Only platform services ask.
    await admin
      .post(checks)
      .send({ policySetVersionId: version.id })
      .expect(403);

    // An organization set's version applies already: no pin.
    const orgSet = await createSet();
    const orgVersion = await createVersion(orgSet.id);
    await admin
      .post(`${base}/${orgSet.id}/versions/${orgVersion.id}/publish`)
      .expect(200);
    expect(await refusal(orgVersion.id)).toBe(
      'POLICY_SET_VERSION_NOT_PINNABLE',
    );

    // Not once its set is archived.
    await admin.post(`${base}/${agentSet.id}/archive`).expect(200);
    expect(await refusal(version.id)).toBe('POLICY_SET_VERSION_NOT_PINNABLE');
  });
});
