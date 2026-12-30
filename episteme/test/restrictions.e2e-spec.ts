import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@episteme/core';

import { asMember, client, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';
import { tokens } from './tokens.js';

const OLGA = { person: uuidv7(), user: uuidv7() };
const ADA = { person: uuidv7(), user: uuidv7() };
const MIA = { person: uuidv7(), user: uuidv7() };
const TOM = { person: uuidv7(), user: uuidv7() };

interface Created {
  id: string;
  version: number;
  openVersion: { id: string };
}

describe('Restricted resources and review rules (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let olga: Client; // owner
  let ada: Client; // approver
  let mia: Client; // a member, no steward
  let tom: Client; // a member, no steward
  let admin: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    olga = await asMember(app, orgId, ['member'], { sub: OLGA.user });
    ada = await asMember(app, orgId, ['member'], { sub: ADA.user });
    mia = await asMember(app, orgId, ['member'], { sub: MIA.user });
    tom = await asMember(app, orgId, ['member'], { sub: TOM.user });
    admin = await asMember(app, orgId, ['admin'], { sub: uuidv7() });
    for (const { person, user } of [OLGA, ADA, MIA, TOM]) {
      await app.get(EventInbox).receive('polis', {
        eventId: uuidv7(),
        eventType: 'person.created',
        schemaVersion: 1,
        aggregateId: person,
        aggregateVersion: 1,
        occurredAt: new Date(),
        organizationId: orgId,
        projectId: null,
        actor: null,
        payload: { personId: person, userId: user, departmentIds: [] },
      } as DomainEvent);
    }
  });

  afterEach(async () => {
    await app.close();
  });

  const resources = () => `/v1/organizations/${orgId}/knowledge/resources`;
  const resource = (id: string) => `${resources()}/${id}`;
  const versions = (id: string) => `${resource(id)}/versions`;
  const rules = (type: string) =>
    `/v1/organizations/${orgId}/knowledge/review-rules/${type}`;

  const create = async (
    as: Client,
    body: Record<string, unknown> = {},
    title = 'Salary bands',
  ) =>
    (
      await as
        .post(resources())
        .send({
          knowledgeType: 'policy',
          title,
          stewards: [
            { role: 'owner', personId: OLGA.person },
            { role: 'approver', personId: ADA.person },
          ],
          content: `# ${title}\n`,
          ...body,
        })
        .expect(201)
    ).body as Created;

  describe('restricted resources', () => {
    it('is a 404 and left out of lists to whoever it is not open to', async () => {
      const team = polis.team(orgId);
      const { id } = await create(olga, {
        access: { mode: 'restricted', teams: [team] },
      });
      await create(olga, {}, 'Travel policy');

      // Stewards and governors see it; others don't.
      await olga.get(resource(id)).expect(200);
      await ada.get(resource(id)).expect(200);
      await admin.get(resource(id)).expect(200);
      await mia.get(resource(id)).expect(404);
      await mia.get(versions(id)).expect(404);
      const titles = async (as: Client) =>
        (
          (await as.get(resources()).expect(200)).body as {
            items: { title: string }[];
          }
        ).items.map((item) => item.title);
      expect(await titles(mia)).toEqual(['Travel policy']);
      expect((await titles(admin)).sort()).toEqual([
        'Salary bands',
        'Travel policy',
      ]);

      // A team named in the list opens it to its members.
      polis.personGroups.set(TOM.person, {
        departmentIds: [],
        teamIds: [team],
      });
      await tom.get(resource(id)).expect(200);
      expect((await titles(tom)).sort()).toEqual([
        'Salary bands',
        'Travel policy',
      ]);

      // Which of these the caller may read.
      const readable = async (as: Client) =>
        (
          await as
            .post(`/v1/organizations/${orgId}/knowledge/readable`)
            .send({ resourceIds: [id, uuidv7()] })
            .expect(200)
        ).body as { resourceIds: string[] };
      expect(await readable(mia)).toEqual({ resourceIds: [] });
      expect(await readable(ada)).toEqual({ resourceIds: [id] });
    });

    it('changes who may read it, records it and announces it', async () => {
      const { id, version } = await create(olga);
      await mia.get(resource(id)).expect(200);
      // Only its owners or governors set it.
      await mia
        .put(`${resource(id)}/access`)
        .send({ mode: 'restricted' })
        .expect(403);
      const restricted = (
        await olga
          .put(`${resource(id)}/access`)
          .set('if-match', `"${version}"`)
          .send({ mode: 'restricted', persons: [MIA.person, MIA.person] })
          .expect(200)
      ).body as { access: unknown };
      expect(restricted.access).toEqual({
        mode: 'restricted',
        persons: [MIA.person],
        teams: [],
        departments: [],
        serviceAccounts: [],
      });
      await mia.get(resource(id)).expect(200);
      await tom.get(resource(id)).expect(404);

      await olga
        .put(`${resource(id)}/access`)
        .send({ mode: 'restricted', teams: [uuidv7()] })
        .expect(400);

      const audit = (await olga.get(`${resource(id)}/audit`).expect(200))
        .body as { items: { action: string }[] };
      expect(audit.items.map((item) => item.action)).toContain(
        'access_changed',
      );
      const updated = (await outboxEvents(app)).filter(
        (event) => event.eventType === 'knowledge-resource.updated',
      );
      expect(updated.at(-1)?.payload).toMatchObject({
        changedFields: ['access'],
        resource: { access: { mode: 'restricted', persons: [MIA.person] } },
      });

      // Back to the organization.
      await olga
        .put(`${resource(id)}/access`)
        .send({ mode: 'organization' })
        .expect(200);
      await tom.get(resource(id)).expect(200);
    });

    it('opens a resource to service accounts named', async () => {
      const account = uuidv7();
      const { id } = await create(olga, {
        access: { mode: 'restricted', serviceAccounts: [account] },
      });
      const as = await asMember(app, orgId, ['member'], {
        sub: account,
        subType: 'service_account',
      });
      await as.get(resource(id)).expect(200);
      const other = await asMember(app, orgId, ['member'], {
        sub: uuidv7(),
        subType: 'service_account',
      });
      await other.get(resource(id)).expect(404);
    });
  });

  describe('review rules', () => {
    it('lists the defaults for every type, sets and resets them', async () => {
      const list = (
        await mia
          .get(`/v1/organizations/${orgId}/knowledge/review-rules`)
          .expect(200)
      ).body as { items: { knowledgeType: string; isDefault: boolean }[] };
      expect(
        list.items.find((item) => item.knowledgeType === 'policy'),
      ).toMatchObject({
        approvalsRequired: 1,
        authorMayApprove: true,
        agentsMayDraft: true,
        isDefault: true,
        version: 0,
      });
      const body = {
        approvalsRequired: 2,
        authorMayApprove: false,
        agentsMayDraft: false,
      };
      await mia.put(rules('policy')).send(body).expect(403);
      const set = await admin.put(rules('policy')).send(body).expect(200);
      expect(set.body).toMatchObject({ ...body, isDefault: false, version: 1 });
      expect(set.headers.etag).toBe('"1"');
      await admin
        .put(rules('policy'))
        .set('if-match', '"7"')
        .send(body)
        .expect(412);
      await admin.delete(rules('policy')).expect(204);
      const events = (await outboxEvents(app)).filter(
        (event) => event.eventType === 'knowledge-review-rules.updated',
      );
      expect(events.map((event) => event.payload)).toEqual([
        { knowledgeType: 'policy', ...body, isDefault: false },
        {
          knowledgeType: 'policy',
          approvalsRequired: 1,
          authorMayApprove: true,
          agentsMayDraft: true,
          isDefault: true,
        },
      ]);
    });

    it('needs approvals from different persons, not the author', async () => {
      await admin
        .put(rules('policy'))
        .send({
          approvalsRequired: 2,
          authorMayApprove: false,
          agentsMayDraft: true,
        })
        .expect(200);
      const { id, openVersion } = await create(olga, {
        stewards: [
          { role: 'owner', personId: OLGA.person },
          { role: 'approver', personId: OLGA.person },
          { role: 'approver', personId: ADA.person },
          { role: 'approver', personId: MIA.person },
        ],
      });
      const version = `${versions(id)}/${openVersion.id}`;
      await olga.post(`${version}/submit`).send({}).expect(200);
      const decide = (as: Client) =>
        as.post(`${version}/decisions`).send({ decision: 'approve' });

      expect((await decide(olga).expect(409)).body.code).toBe('SELF_APPROVAL');
      expect((await decide(ada).expect(200)).body.state).toBe('in_review');
      expect((await decide(ada).expect(409)).body.code).toBe(
        'ALREADY_APPROVED',
      );
      expect((await decide(mia).expect(200)).body.state).toBe('approved');
      const reviews = (await olga.get(`${version}/reviews`).expect(200))
        .body as {
        items: { state: string; approvalsRequired: number; decisions: [] }[];
      };
      expect(reviews.items[0]).toMatchObject({
        state: 'approved',
        approvalsRequired: 2,
      });
      expect(reviews.items[0].decisions).toHaveLength(2);
    });

    it('approves at once with no approvals, publishing for whoever may publish', async () => {
      await admin
        .put(rules('runbook'))
        .send({
          approvalsRequired: 0,
          authorMayApprove: true,
          agentsMayDraft: true,
        })
        .expect(200);
      const mine = await create(admin, { knowledgeType: 'runbook' });
      const published = await admin
        .post(`${versions(mine.id)}/${mine.openVersion.id}/submit`)
        .send({})
        .expect(200);
      expect(published.body.state).toBe('published');

      const theirs = await create(olga, { knowledgeType: 'runbook' });
      const approved = await olga
        .post(`${versions(theirs.id)}/${theirs.openVersion.id}/submit`)
        .send({})
        .expect(200);
      expect(approved.body.state).toBe('approved');
    });

    it('keeps drafting a type to people when the rules say so', async () => {
      await admin
        .put(rules('policy'))
        .send({
          approvalsRequired: 1,
          authorMayApprove: true,
          agentsMayDraft: false,
        })
        .expect(200);
      const agent = client(
        app,
        await tokens.sign({
          sub: uuidv7(),
          sub_type: 'service_account',
          org_id: orgId,
          org_roles: ['member'],
          project_roles: {},
          agent_id: uuidv7(),
          scope: 'api',
        }),
      );
      const refused = await agent
        .post(resources())
        .send({
          knowledgeType: 'policy',
          title: 'Drafted by an agent',
          stewards: [{ role: 'owner', personId: OLGA.person }],
          content: '# Draft\n',
        })
        .expect(409);
      expect(refused.body.code).toBe('AGENTS_MAY_NOT_DRAFT');
      await agent
        .post(resources())
        .send({
          knowledgeType: 'runbook',
          title: 'Drafted by an agent',
          stewards: [{ role: 'owner', personId: OLGA.person }],
          content: '# Draft\n',
        })
        .expect(201);
    });
  });
});
