import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

import { createApp, MISSING_ID } from './app.js';
import { asMember, asOwner, type Client, foundOrganization } from './auth.js';
import { outboxEvents } from './outbox.js';

const AGENT = '0193b1a0-0000-7000-8000-000000000001';

describe('Agent placements (e2e)', () => {
  let app: INestApplication<App>;
  let orgId: string;
  let owner: Client;
  let org: string;
  let path: string;

  beforeEach(async () => {
    app = await createApp();
    orgId = (await foundOrganization(app, 'acme')).id;
    owner = await asOwner(app, orgId);
    org = `/v1/organizations/${orgId}`;
    path = `${org}/agent-placements/${AGENT}`;
  });

  afterEach(async () => {
    await app.close();
  });

  const make = async (kind: 'departments' | 'teams', slug: string) =>
    (
      await owner
        .post(`${org}/${kind}`)
        .send({ name: slug, slug, description: '' })
        .expect(201)
    ).body.id as string;
  const person = async (email: string) =>
    (
      await owner
        .post(`${org}/persons`)
        .send({ name: email, email })
        .expect(201)
    ).body.id as string;
  const placed = async () =>
    (await outboxEvents(app)).filter(
      (event) => event.eventType === 'agent-placement.changed',
    );

  it('is empty at first, then holds what was put, and says so once', async () => {
    const empty = {
      agentId: AGENT,
      organizationId: orgId,
      departmentId: null,
      teamIds: [],
      responsibilities: [],
      updatedAt: null,
      version: 0,
    };
    expect((await owner.get(path).expect(200)).body).toEqual(empty);
    await owner
      .put(path)
      .send({ departmentId: null, teamIds: [], responsibilities: [] })
      .expect(200)
      .expect(({ body }) => expect(body).toEqual(empty));

    const departmentId = await make('departments', 'engineering');
    const platform = await make('teams', 'platform');
    const experience = await make('teams', 'experience');
    const maya = await person('maya@example.com');
    const body = {
      departmentId,
      teamIds: [experience, platform, experience],
      responsibilities: [
        { description: ' Faster delivery ', ownerPersonId: maya },
        { description: 'Triage', ownerPersonId: null },
      ],
    };
    const changed = await owner.put(path).send(body).expect(200);
    expect(changed.headers.etag).toBe('"1"');
    expect(changed.body).toEqual({
      ...empty,
      departmentId,
      teamIds: [platform, experience].sort(),
      responsibilities: [
        { description: 'Faster delivery', ownerPersonId: maya },
        { description: 'Triage', ownerPersonId: null },
      ],
      updatedAt: expect.any(String),
      version: 1,
    });
    await owner
      .put(path)
      .send(body)
      .expect(200)
      .expect((again) => expect(again.body.version).toBe(1));
    expect((await owner.get(path).expect(200)).body).toEqual(changed.body);

    const events = await placed();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      aggregateId: AGENT,
      aggregateVersion: 1,
      payload: {
        agentId: AGENT,
        departmentId,
        teamIds: [platform, experience].sort(),
      },
    });
  });

  it('joins only active departments and teams, and stays in archived ones', async () => {
    const departmentId = await make('departments', 'engineering');
    const teamId = await make('teams', 'platform');
    const body = { departmentId, teamIds: [teamId], responsibilities: [] };
    await owner.put(path).send(body).expect(200);
    await owner.post(`${org}/departments/${departmentId}/archive`).expect(200);
    await owner.post(`${org}/teams/${teamId}/archive`).expect(200);

    await owner
      .put(path)
      .send({
        ...body,
        responsibilities: [{ description: 'Triage', ownerPersonId: null }],
      })
      .expect(200);
    const other = `${org}/agent-placements/${MISSING_ID}`;
    const none = { departmentId: null, teamIds: [], responsibilities: [] };
    const department = await owner
      .put(other)
      .send({ ...none, departmentId })
      .expect(409);
    expect(department.body.code).toBe('DEPARTMENT_ARCHIVED');
    const team = await owner
      .put(other)
      .send({ ...none, teamIds: [teamId] })
      .expect(409);
    expect(team.body.code).toBe('TEAM_ARCHIVED');
    // Refused changes leave nothing behind.
    expect((await owner.get(other).expect(200)).body.version).toBe(0);
  });

  it('refuses what the organization doesn’t have, stale changes and members', async () => {
    const none = { departmentId: null, teamIds: [], responsibilities: [] };
    const globex = (await foundOrganization(app, 'globex')).id;
    const foreign = (
      await (
        await asOwner(app, globex)
      )
        .post(`/v1/organizations/${globex}/teams`)
        .send({ name: 'x', slug: 'xyz' })
        .expect(201)
    ).body.id as string;
    await owner
      .put(path)
      .send({ ...none, departmentId: MISSING_ID })
      .expect(404);
    await owner
      .put(path)
      .send({ ...none, teamIds: [foreign] })
      .expect(404);
    await owner
      .put(path)
      .send({
        ...none,
        responsibilities: [{ description: 'x', ownerPersonId: MISSING_ID }],
      })
      .expect(404);
    await owner
      .put(path)
      .send({
        ...none,
        responsibilities: [{ description: '  ', ownerPersonId: null }],
      })
      .expect(400);

    const teamId = await make('teams', 'platform');
    await owner
      .put(path)
      .set('If-Match', '"0"')
      .send({ ...none, teamIds: [teamId] })
      .expect(200);
    await owner.put(path).set('If-Match', '"0"').send(none).expect(412);

    const member = await asMember(app, orgId, ['member'], { sub: 'user-2' });
    await member.get(path).expect(200);
    await member.put(path).send(none).expect(403);
  });

  it('leaves a deleted person’s responsibilities without an owner', async () => {
    const maya = await person('maya@example.com');
    const ada = await person('ada@example.com');
    await owner
      .put(path)
      .send({
        departmentId: null,
        teamIds: [],
        responsibilities: [
          { description: 'Delivery', ownerPersonId: maya },
          { description: 'Triage', ownerPersonId: ada },
        ],
      })
      .expect(200);
    await owner.delete(`${org}/persons/${maya}`).expect(204);
    const { body } = await owner.get(path).expect(200);
    expect(body).toMatchObject({
      version: 2,
      responsibilities: [
        { description: 'Delivery', ownerPersonId: null },
        { description: 'Triage', ownerPersonId: ada },
      ],
    });
    expect((await placed()).map((event) => event.aggregateVersion)).toEqual([
      1, 2,
    ]);
  });

  it('takes first changes at the same time in turn', async () => {
    const teams = [await make('teams', 'one'), await make('teams', 'two')];
    await Promise.all(
      teams.map((teamId) =>
        owner
          .put(path)
          .send({ departmentId: null, teamIds: [teamId], responsibilities: [] })
          .expect(200),
      ),
    );
    expect((await owner.get(path).expect(200)).body.version).toBe(2);
  });
});
