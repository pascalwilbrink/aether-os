import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@episteme/core';

import { asMember, client, createApp, type Client } from './app.js';
import { tokens } from './tokens.js';
import type { FakePolis } from './fake-polis.js';

const OLGA = { person: uuidv7(), user: uuidv7() };

interface Created {
  id: string;
  openVersion: { id: string; revision: number; checksum: string };
}

describe('Concepts (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let olga: Client; // a member, every concept's owner
  let admin: Client; // approves and publishes
  let viewer: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    olga = await asMember(app, orgId, ['member'], { sub: OLGA.user });
    admin = await asMember(app, orgId, ['admin'], { sub: uuidv7() });
    viewer = await asMember(app, orgId, ['viewer'], { sub: uuidv7() });
    await app.get(EventInbox).receive('polis', {
      eventId: uuidv7(),
      eventType: 'person.created',
      schemaVersion: 1,
      aggregateId: OLGA.person,
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: null,
      actor: null,
      payload: { personId: OLGA.person, userId: OLGA.user, departmentIds: [] },
    } as DomainEvent);
  });

  afterEach(async () => {
    await app.close();
  });

  const resources = () => `/v1/organizations/${orgId}/knowledge/resources`;
  const versions = (resourceId: string) =>
    `${resources()}/${resourceId}/versions`;
  const concepts = () => `/v1/organizations/${orgId}/concepts`;

  const createConcept = async (
    fields: Record<string, unknown>,
    overrides: Record<string, unknown> = {},
    by: Client = olga,
  ): Promise<Created> =>
    (
      await by
        .post(resources())
        .send({
          knowledgeType: 'concept',
          title: String(fields.prefLabel),
          stewards: [{ role: 'owner', personId: OLGA.person }],
          content: `More about ${String(fields.prefLabel)}.`,
          fields,
          ...overrides,
        })
        .expect(201)
    ).body as Created;

  /** Submit (by Olga), approve and publish (by the admin, no approvers named). */
  const publish = async (resourceId: string, versionId: string) => {
    await olga
      .post(`${versions(resourceId)}/${versionId}/submit`)
      .send({})
      .expect(200);
    await admin
      .post(`${versions(resourceId)}/${versionId}/decisions`)
      .send({ decision: 'approve' })
      .expect(200);
    await admin
      .post(`${versions(resourceId)}/${versionId}/publish`)
      .send({})
      .expect(200);
  };

  const published = async (fields: Record<string, unknown>, overrides = {}) => {
    const concept = await createConcept(fields, overrides);
    await publish(concept.id, concept.openVersion.id);
    return concept;
  };

  it('keeps fields on concept versions only, checksummed with the Markdown', async () => {
    const incident = await createConcept({
      prefLabel: ' Incident ',
      altLabels: ['incident', 'Outage'],
      definition: 'An unplanned interruption of a service.',
    });
    const version = await viewer
      .get(`${versions(incident.id)}/${incident.openVersion.id}`)
      .expect(200);
    expect(version.body.fields).toEqual({
      prefLabel: 'Incident',
      altLabels: ['Outage'],
      hiddenLabels: [],
      definition: 'An unplanned interruption of a service.',
      examples: [],
      broader: [],
      related: [],
      exactMatch: [],
      closeMatch: [],
      schemaRef: null,
    });

    // Changing only the fields is an edit with a new checksum.
    const edited = await olga
      .put(`${versions(incident.id)}/${incident.openVersion.id}`)
      .send({
        content: 'More about Incident.',
        fields: { prefLabel: 'Incident', definition: 'Anything unplanned.' },
      })
      .expect(200);
    expect(edited.body.revision).toBe(2);
    expect(edited.body.checksum).not.toBe(version.body.checksum);
    // Left out, they stay; the same again changes nothing.
    const same = await olga
      .put(`${versions(incident.id)}/${incident.openVersion.id}`)
      .send({ content: 'More about Incident.' })
      .expect(200);
    expect(same.body).toMatchObject({
      revision: 2,
      fields: { definition: 'Anything unplanned.' },
    });

    // A concept needs fields; other types take none.
    const missing = await olga
      .post(resources())
      .send({
        knowledgeType: 'concept',
        title: 'P1',
        stewards: [{ role: 'owner', personId: OLGA.person }],
        content: '',
      })
      .expect(400);
    expect(missing.body.errors[0]).toMatchObject({ pointer: '/fields' });
    await olga
      .post(resources())
      .send({
        knowledgeType: 'policy',
        title: 'Travel',
        stewards: [{ role: 'owner', personId: OLGA.person }],
        content: 'Economy.',
        fields: { prefLabel: 'Travel', definition: 'x' },
      })
      .expect(400);
    const policy = await olga
      .post(resources())
      .send({
        knowledgeType: 'policy',
        title: 'Travel',
        stewards: [{ role: 'owner', personId: OLGA.person }],
        content: 'Economy.',
      })
      .expect(201);
    const policyVersion = await viewer
      .get(`${versions(policy.body.id)}/${policy.body.openVersion.id}`)
      .expect(200);
    expect(policyVersion.body.fields).toBeNull();
  });

  it('looks concepts up by label, published only, with their neighbours', async () => {
    const incident = await published({
      prefLabel: 'Incident',
      definition: 'An unplanned interruption of a service.',
    });
    const p1 = await published({
      prefLabel: 'P1 incident',
      altLabels: ['P1', 'Sev 1'],
      hiddenLabels: ['sev1'],
      definition: 'An incident that stops customers from working.',
      examples: [
        { text: 'Checkout is down.' },
        { text: 'A typo on the pricing page.', counterexample: true },
      ],
      broader: [incident.id],
    });
    const postmortem = await published({
      prefLabel: 'Postmortem',
      definition: 'What we write after an incident.',
      related: [p1.id],
    });
    // A draft isn't found.
    await createConcept({ prefLabel: 'P1', definition: 'Never published.' });

    for (const [label, match] of [
      ['p1 INCIDENT', 'prefLabel'],
      ['sev-1', 'altLabel'],
      ['SEV1', 'hiddenLabel'],
    ] as const) {
      const found = await viewer.get(concepts()).query({ label }).expect(200);
      expect(found.body.items).toHaveLength(1);
      expect(found.body.items[0]).toMatchObject({
        resourceId: p1.id,
        prefLabel: 'P1 incident',
        definition: 'An incident that stops customers from working.',
        match,
        appliesHere: null,
      });
    }
    expect(
      (await viewer.get(concepts()).query({ label: 'outage' }).expect(200)).body
        .items,
    ).toEqual([]);

    // Every concept, by label, a page at a time.
    const first = await viewer.get(concepts()).query({ limit: 2 }).expect(200);
    expect(
      first.body.items.map((c: { prefLabel: string }) => c.prefLabel),
    ).toEqual(['Incident', 'P1 incident']);
    const second = await viewer
      .get(concepts())
      .query({ limit: 2, cursor: first.body.nextCursor })
      .expect(200);
    expect(second.body).toMatchObject({
      items: [{ prefLabel: 'Postmortem' }],
      nextCursor: null,
    });

    const detail = await viewer.get(`${concepts()}/${p1.id}`).expect(200);
    expect(detail.body).toMatchObject({
      resourceId: p1.id,
      versionNumber: 1,
      hiddenLabels: ['sev1'],
      examples: [
        { text: 'Checkout is down.', counterexample: false },
        { text: 'A typo on the pricing page.', counterexample: true },
      ],
      broader: [{ resourceId: incident.id, prefLabel: 'Incident' }],
      narrower: [],
      related: [],
    });
    const parent = await viewer.get(`${concepts()}/${incident.id}`).expect(200);
    expect(parent.body.narrower).toEqual([
      {
        resourceId: p1.id,
        prefLabel: 'P1 incident',
        definition: 'An incident that stops customers from working.',
      },
    ]);
    expect(
      (await viewer.get(`${concepts()}/${postmortem.id}`).expect(200)).body
        .related,
    ).toMatchObject([{ resourceId: p1.id }]);
    // A resource that isn't a published concept is no concept.
    const draft = await createConcept({ prefLabel: 'Draft', definition: 'x' });
    await viewer.get(`${concepts()}/${draft.id}`).expect(404);
  });

  it('checks what a concept names, cycles and labels on submit', async () => {
    const incident = await published({
      prefLabel: 'Incident',
      definition: 'An unplanned interruption.',
    });
    const p1 = await published({
      prefLabel: 'P1 incident',
      definition: 'A severe incident.',
      broader: [incident.id],
    });

    // Naming a concept that isn't published.
    const unpublished = await createConcept({
      prefLabel: 'Outage',
      definition: 'x',
    });
    const naming = await createConcept({
      prefLabel: 'Downtime',
      definition: 'x',
      related: [unpublished.id],
    });
    const refused = await olga
      .post(`${versions(naming.id)}/${naming.openVersion.id}/submit`)
      .send({})
      .expect(409);
    expect(refused.body.code).toBe('UNKNOWN_CONCEPT');

    // Incident's next version naming P1 as broader would make a cycle.
    const next = await olga
      .post(versions(incident.id))
      .send({
        content: 'More.',
        fields: {
          prefLabel: 'Incident',
          definition: 'An unplanned interruption.',
          broader: [p1.id],
        },
      })
      .expect(201);
    const cycle = await olga
      .post(`${versions(incident.id)}/${next.body.id}/submit`)
      .send({})
      .expect(409);
    expect(cycle.body.code).toBe('CONCEPT_CYCLE');
    // Itself, at once.
    await olga
      .put(`${versions(incident.id)}/${next.body.id}`)
      .send({
        content: 'More.',
        fields: {
          prefLabel: 'Incident',
          definition: 'x',
          broader: [incident.id],
        },
      })
      .expect(400);

    // The same preferred label, same owner, overlapping scopes.
    const again = await createConcept({
      prefLabel: 'incident',
      definition: 'Another meaning.',
    });
    const taken = await olga
      .post(`${versions(again.id)}/${again.openVersion.id}/submit`)
      .send({})
      .expect(409);
    expect(taken.body.code).toBe('CONCEPT_LABEL_TAKEN');
    // A project's concept may share it, and name the organization's.
    const projectId = polis.project(orgId);
    const projectMember = await asMember(app, orgId, ['member'], {
      sub: OLGA.user,
      projectRoles: { [projectId]: 'editor' },
    });
    const own = await createConcept(
      {
        prefLabel: 'Incident',
        definition: 'What this project calls an incident.',
        broader: [incident.id],
      },
      { projectId },
      projectMember,
    );
    await projectMember
      .post(`${versions(own.id)}/${own.openVersion.id}/submit`)
      .send({})
      .expect(200);
  });

  it('ranks the concepts applying in the context first, and hides unreadable projects', async () => {
    const projectId = polis.project(orgId);
    const editor = await asMember(app, orgId, ['member'], {
      sub: OLGA.user,
      projectRoles: { [projectId]: 'editor' },
    });
    const approver = await asMember(app, orgId, ['member'], {
      sub: uuidv7(),
      projectRoles: { [projectId]: 'approver' },
    });
    await published({
      prefLabel: 'Customer',
      definition: 'Anyone who pays us.',
    });
    const own = await createConcept(
      {
        prefLabel: 'Customer',
        definition: 'A team using the support portal.',
      },
      { projectId },
      editor,
    );
    const path = `${versions(own.id)}/${own.openVersion.id}`;
    await editor.post(`${path}/submit`).send({}).expect(200);
    await approver
      .post(`${path}/decisions`)
      .send({ decision: 'approve' })
      .expect(200);
    await approver.post(`${path}/publish`).send({}).expect(200);

    const inProject = await editor
      .get(concepts())
      .query({ label: 'customer', projectId })
      .expect(200);
    expect(
      inProject.body.items.map(
        (c: { definition: string; appliesHere: boolean }) => [
          c.definition,
          c.appliesHere,
        ],
      ),
    ).toEqual([
      ['A team using the support portal.', true],
      ['Anyone who pays us.', true],
    ]);
    // Someone who can't read the project sees the organization's only.
    const outside = await viewer
      .get(concepts())
      .query({ label: 'customer' })
      .expect(200);
    expect(outside.body.items).toMatchObject([
      { definition: 'Anyone who pays us.' },
    ]);
    await viewer.get(`${concepts()}/${own.id}`).expect(404);
  });

  it('refuses to archive a concept others name as broader, and retitles on publish', async () => {
    const incident = await published({
      prefLabel: 'Incident',
      definition: 'An unplanned interruption.',
    });
    const p1 = await published({
      prefLabel: 'P1 incident',
      definition: 'A severe incident.',
      broader: [incident.id],
    });
    const refused = await admin
      .post(`${resources()}/${incident.id}/archive`)
      .send({})
      .expect(409);
    expect(refused.body.code).toBe('CONCEPT_IN_USE');

    // P1's next version drops it (and renames itself): then it can go.
    const next = await olga
      .post(versions(p1.id))
      .send({
        content: 'Renamed.',
        fields: { prefLabel: 'Severity 1 incident', definition: 'Severe.' },
      })
      .expect(201);
    await publish(p1.id, next.body.id);
    const renamed = await viewer.get(`${resources()}/${p1.id}`).expect(200);
    expect(renamed.body.title).toBe('Severity 1 incident');
    await admin
      .post(`${resources()}/${incident.id}/archive`)
      .send({})
      .expect(200);
    await viewer.get(`${concepts()}/${incident.id}`).expect(404);
  });

  it("serves a concept's neighbourhood to a depth", async () => {
    const incident = await published({
      prefLabel: 'Incident',
      definition: 'Something broke.',
    });
    const p1 = await published({
      prefLabel: 'P1 incident',
      definition: 'Customers cannot work.',
      broader: [incident.id],
    });
    const db = await published({
      prefLabel: 'Database P1',
      definition: 'A P1 in a database.',
      broader: [p1.id],
    });
    const one = await viewer.get(`${concepts()}/${db.id}/related`).expect(200);
    expect(
      one.body.nodes.map((n: { prefLabel: string }) => n.prefLabel),
    ).toEqual(['Database P1', 'P1 incident']);
    expect(one.body.edges).toEqual([
      { from: db.id, to: p1.id, kind: 'broader' },
    ]);
    const two = await viewer
      .get(`${concepts()}/${db.id}/related`)
      .query({ depth: 2 })
      .expect(200);
    expect(two.body).toMatchObject({ rootId: db.id, truncated: false });
    expect(two.body.nodes).toHaveLength(3);
    await viewer
      .get(`${concepts()}/${db.id}/related`)
      .query({ depth: 4 })
      .expect(400);
    await viewer.get(`${concepts()}/${uuidv7()}/related`).expect(404);
  });

  it('exports the published concepts as JSON-LD and Turtle', async () => {
    const incident = await published({
      prefLabel: 'Incident',
      definition: 'Something broke.',
    });
    await published({
      prefLabel: 'P1 incident',
      altLabels: ['Sev 1'],
      definition: 'Customers "cannot" work.',
      broader: [incident.id],
    });
    await createConcept({
      prefLabel: 'Draft only',
      definition: 'Not published.',
    });

    const jsonld = await viewer.get(`${concepts()}/export`).expect(200);
    expect(jsonld.headers['content-type']).toContain('application/ld+json');
    const document = JSON.parse(jsonld.text) as {
      '@graph': Record<string, unknown>[];
    };
    const labels = document['@graph']
      .filter((node) => node['@type'] === 'skos:Concept')
      .map((node) => node['skos:prefLabel']);
    expect(labels).toEqual(['Incident', 'P1 incident']);
    expect(
      document['@graph'].find((node) => node['skos:prefLabel'] === 'Incident'),
    ).toMatchObject({
      '@id': `urn:aether-os:org:${orgId}:concept:${incident.id}`,
      'skos:narrower': [expect.any(Object)],
    });

    const turtle = await viewer
      .get(`${concepts()}/export`)
      .query({ format: 'turtle' })
      .expect(200);
    expect(turtle.headers['content-type']).toContain('text/turtle');
    expect(turtle.text).toContain('skos:prefLabel "P1 incident"');
    expect(turtle.text).toContain(
      'skos:definition "Customers \\"cannot\\" work."',
    );
    await viewer
      .get(`${concepts()}/export`)
      .query({ format: 'rdf' })
      .expect(400);
  });

  it('imports a glossary as drafts, skipping what is taken or broken', async () => {
    await published({ prefLabel: 'Incident', definition: 'Something broke.' });
    const csv = [
      'label,synonyms,definition,broader',
      'P1 incident,P1; Sev 1,Customers cannot work.,Incident',
      'Database P1,,A P1 in a database.,P1 incident; Nowhere',
      'Incident,,Already there.,',
      'No definition,,,',
    ].join('\n');
    const imported = await olga
      .post(`${concepts()}/imports`)
      .send({
        format: 'csv',
        content: csv,
        stewards: [{ role: 'owner', personId: OLGA.person }],
      })
      .expect(201);
    expect(
      imported.body.created.map((c: { prefLabel: string }) => c.prefLabel),
    ).toEqual(['P1 incident', 'Database P1']);
    expect(imported.body.created[1].unresolved).toEqual(['Nowhere']);
    expect(
      imported.body.skipped.map((s: { source: string }) => s.source).sort(),
    ).toEqual(['line 4', 'line 5']);

    const [p1, db] = imported.body.created as { resourceId: string }[];
    const resource = await olga
      .get(`${resources()}/${db!.resourceId}`)
      .expect(200);
    expect(resource.body).toMatchObject({
      status: 'draft',
      tags: ['imported'],
    });
    const draft = await olga
      .get(`${versions(db!.resourceId)}/${resource.body.openVersion.id}`)
      .expect(200);
    expect(draft.body.fields).toMatchObject({
      prefLabel: 'Database P1',
      broader: [p1!.resourceId],
    });

    // Nothing importable is refused, and a viewer may not draft.
    await olga
      .post(`${concepts()}/imports`)
      .send({
        format: 'csv',
        content: 'label,definition\nIncident,Again.',
        stewards: [{ role: 'owner', personId: OLGA.person }],
      })
      .expect(400);
    await viewer
      .post(`${concepts()}/imports`)
      .send({
        format: 'jsonld',
        content: '{}',
        stewards: [{ role: 'owner', personId: OLGA.person }],
      })
      .expect(403);
  });

  it("counts agents' lookups that find nothing, until a concept answers them", async () => {
    const projectId = polis.project(orgId);
    const agent = client(
      app,
      await tokens.sign({
        sub: uuidv7(),
        sub_type: 'service_account',
        org_id: orgId,
        org_roles: ['member'],
        project_roles: { [projectId]: 'editor' },
        project_id: projectId,
        task_id: uuidv7(),
        agent_id: uuidv7(),
        scope: 'api',
      }),
    );
    for (const term of ['Blast radius', 'blast-radius']) {
      await agent.get(concepts()).query({ label: term, projectId }).expect(200);
    }
    // A person's lookup isn't counted.
    await olga.get(concepts()).query({ label: 'Runbook owner' }).expect(200);

    const misses = await admin.get(`${concepts()}/misses`).expect(200);
    expect(misses.body.items).toEqual([
      expect.objectContaining({
        label: 'blast radius',
        term: 'blast-radius',
        projectId,
        count: 2,
      }),
    ]);
    // Someone who can't read the project doesn't see its misses.
    expect(
      (await viewer.get(`${concepts()}/misses`).expect(200)).body.items,
    ).toEqual([]);

    await published({
      prefLabel: 'Blast radius',
      definition: 'What a change can break.',
    });
    expect(
      (await admin.get(`${concepts()}/misses`).expect(200)).body.items,
    ).toEqual([]);
  });
});
