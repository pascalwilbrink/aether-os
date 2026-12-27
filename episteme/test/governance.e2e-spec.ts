import { createHash } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@episteme/core';
import {
  KnowledgeFileSweeper,
  KnowledgeSchedulesService,
} from '@episteme/knowledge';

import { asMember, createApp, type Client } from './app.js';
import type { FakeAttachmentFiles } from './fake-attachment-files.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const OLGA = { person: uuidv7(), user: uuidv7() };
const ADA = { person: uuidv7(), user: uuidv7() };
const MIA = { person: uuidv7(), user: uuidv7() };
const DAY = 86_400_000;

interface Created {
  id: string;
  version: number;
  openVersion: { id: string; revision: number };
}

describe('Governance over time (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let files: FakeAttachmentFiles;
  let orgId: string;
  let olga: Client; // owner
  let ada: Client; // approver
  let mia: Client; // no steward
  let admin: Client;

  beforeEach(async () => {
    ({ app, polis, files } = await createApp());
    orgId = polis.organization();
    olga = await asMember(app, orgId, ['member'], { sub: OLGA.user });
    ada = await asMember(app, orgId, ['member'], { sub: ADA.user });
    mia = await asMember(app, orgId, ['member'], { sub: MIA.user });
    admin = await asMember(app, orgId, ['admin'], { sub: uuidv7() });
    for (const { person, user } of [OLGA, ADA, MIA]) {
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

  const create = async (title = 'Travel policy', knowledgeType = 'policy') =>
    (
      await olga
        .post(resources())
        .send({
          knowledgeType,
          title,
          stewards: [
            { role: 'owner', personId: OLGA.person },
            { role: 'approver', personId: ADA.person },
          ],
          content: `# ${title}\n`,
        })
        .expect(201)
    ).body as Created;

  const publish = async (id: string, versionId: string) => {
    await olga
      .post(`${versions(id)}/${versionId}/submit`)
      .send({})
      .expect(200);
    await ada
      .post(`${versions(id)}/${versionId}/decisions`)
      .send({ decision: 'approve' })
      .expect(200);
    return (
      await admin
        .post(`${versions(id)}/${versionId}/publish`)
        .send({})
        .expect(200)
    ).body as { id: string; checksum: string };
  };

  const published = async (title?: string, type?: string) => {
    const created = await create(title, type);
    await publish(created.id, created.openVersion.id);
    return created;
  };

  const eventsOf = async (type: string) =>
    (await outboxEvents(app)).filter((event) => event.eventType === type);

  it('marks a resource for review when its review is due, until a person confirms it', async () => {
    const { id } = await published();
    const before = (await olga.get(resource(id)).expect(200)).body;
    expect(before).toMatchObject({
      status: 'active',
      reviewIntervalDays: null,
      reviewDueAt: null,
      lastReviewedAt: before.publishedAt,
      expiresAt: null,
      supersededBy: null,
    });

    // Only owners or governors set it.
    await mia
      .put(`${resource(id)}/review-schedule`)
      .send({ reviewIntervalDays: 30, expiresAt: null })
      .expect(403);
    await olga
      .put(`${resource(id)}/review-schedule`)
      .send({
        reviewIntervalDays: 30,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      })
      .expect(400);
    const scheduled = await olga
      .put(`${resource(id)}/review-schedule`)
      .set('if-match', `"${before.version}"`)
      .send({ reviewIntervalDays: 30, expiresAt: null })
      .expect(200);
    expect(scheduled.body.reviewIntervalDays).toBe(30);
    expect(Date.parse(scheduled.body.reviewDueAt)).toBe(
      Date.parse(before.publishedAt) + 30 * DAY,
    );
    expect(scheduled.headers.etag).toBe(`"${scheduled.body.version}"`);
    expect(
      (await eventsOf('knowledge-resource.updated')).at(-1)?.payload,
    ).toMatchObject({ changedFields: ['reviewSchedule'] });

    const schedules = app.get(KnowledgeSchedulesService);
    expect(await schedules.tick(new Date(Date.now() + 29 * DAY))).toBe(0);
    expect(await schedules.tick(new Date(Date.now() + 31 * DAY))).toBe(1);
    const due = (await olga.get(resource(id)).expect(200)).body;
    // Still authoritative, flagged.
    expect(due).toMatchObject({ status: 'under_review' });
    expect(due.publishedVersion).not.toBeNull();
    const [reviewDue] = await eventsOf('knowledge-resource.review-due');
    expect(reviewDue).toMatchObject({
      actor: null,
      payload: { resource: { id, status: 'under_review' } },
    });
    expect(await schedules.tick(new Date(Date.now() + 31 * DAY))).toBe(0);

    // People who may: its approver, not someone else, never an agent.
    await mia
      .post(`${resource(id)}/confirm-review`)
      .send({})
      .expect(403);
    const agent = await asMember(app, orgId, ['admin'], {
      subType: 'service_account',
    });
    await agent
      .post(`${resource(id)}/confirm-review`)
      .send({})
      .expect(403);
    const confirmed = await ada
      .post(`${resource(id)}/confirm-review`)
      .send({ comment: 'Still right.' })
      .expect(200);
    expect(confirmed.body.status).toBe('active');
    expect(Date.parse(confirmed.body.reviewDueAt)).toBe(
      Date.parse(confirmed.body.lastReviewedAt) + 30 * DAY,
    );
    expect(
      (await eventsOf('knowledge-resource.reviewed'))[0].payload,
    ).toMatchObject({ nextReviewDueAt: confirmed.body.reviewDueAt });
    const audit = (await olga.get(`${resource(id)}/audit`).expect(200)).body;
    expect(
      audit.items.map((entry: { action: string }) => entry.action),
    ).toEqual(
      expect.arrayContaining([
        'review_schedule_changed',
        'review_due',
        'review_confirmed',
      ]),
    );

    // A draft never published has nothing to confirm.
    const draft = await create('Draft only');
    await admin
      .post(`${resource(draft.id)}/confirm-review`)
      .send({})
      .expect(409);
  });

  it('expires a resource at expiresAt, withdrawn from Seshat but still readable, until a new version is published', async () => {
    const { id } = await published();
    const expiresAt = new Date(Date.now() + 10 * DAY);
    await olga
      .put(`${resource(id)}/review-schedule`)
      .send({ reviewIntervalDays: null, expiresAt: expiresAt.toISOString() })
      .expect(200);
    const schedules = app.get(KnowledgeSchedulesService);
    expect(await schedules.tick(new Date(expiresAt.getTime() + 1000))).toBe(1);

    const expired = (await olga.get(resource(id)).expect(200)).body;
    expect(expired.status).toBe('expired');
    expect(expired.publishedVersion).not.toBeNull();
    const [event] = await eventsOf('knowledge-resource.expired');
    expect(event.payload).toMatchObject({
      expiresAt: expiresAt.toISOString(),
      withdrawnVersionId: expired.publishedVersion.id,
    });
    const withdrawn = await eventsOf('knowledge-version.withdrawn');
    expect(withdrawn.at(-1)?.payload).toMatchObject({
      reason: 'resource_expired',
      version: { id: expired.publishedVersion.id },
    });
    // Not confirmed back: it needs a new version.
    await ada
      .post(`${resource(id)}/confirm-review`)
      .send({})
      .expect(409);

    const next = await olga
      .post(versions(id))
      .send({ content: '# Travel policy, renewed\n' })
      .expect(201);
    await publish(id, next.body.id);
    const renewed = (await olga.get(resource(id)).expect(200)).body;
    expect(renewed.status).toBe('active');
    // The expiry applied, so it's gone.
    expect(renewed.expiresAt).toBeNull();
  });

  it('links resources, refuses cycles and duplicates, and lists what depends on one', async () => {
    const a = await published('Booking procedure', 'procedure');
    const b = await published('Travel policy');
    const c = await create('Booking runbook', 'runbook');

    await mia
      .post(`${resource(a.id)}/relationships`)
      .send({ toResourceId: b.id, type: 'depends_on' })
      .expect(403);
    const link = await olga
      .post(`${resource(a.id)}/relationships`)
      .send({ toResourceId: b.id, type: 'depends_on' })
      .expect(201);
    expect(link.body).toMatchObject({
      fromResourceId: a.id,
      toResourceId: b.id,
      toVersionId: null,
      type: 'depends_on',
      direction: 'outgoing',
      other: { id: b.id, title: 'Travel policy', knowledgeType: 'policy' },
      createdBy: { sub: OLGA.user },
    });
    expect(link.headers.location).toBe(
      `${resource(a.id)}/relationships/${link.body.id}`,
    );
    expect(
      (
        await olga
          .post(`${resource(a.id)}/relationships`)
          .send({ toResourceId: b.id, type: 'depends_on' })
          .expect(409)
      ).body.code,
    ).toBe('RELATIONSHIP_EXISTS');
    expect(
      (
        await olga
          .post(`${resource(b.id)}/relationships`)
          .send({ toResourceId: a.id, type: 'depends_on' })
          .expect(409)
      ).body.code,
    ).toBe('RELATIONSHIP_CYCLE');
    // Another type isn't a cycle.
    await olga
      .post(`${resource(b.id)}/relationships`)
      .send({ toResourceId: a.id, type: 'references' })
      .expect(201);
    await olga
      .post(`${resource(a.id)}/relationships`)
      .send({ toResourceId: b.id, type: 'supersedes' })
      .expect(400);
    expect(
      (
        await olga
          .post(`${resource(a.id)}/relationships`)
          .send({ toResourceId: uuidv7(), type: 'related_to' })
          .expect(409)
      ).body.code,
    ).toBe('UNKNOWN_RESOURCE');
    expect(
      (
        await olga
          .post(`${resource(a.id)}/relationships`)
          .send({
            toResourceId: b.id,
            toVersionId: uuidv7(),
            type: 'derived_from',
          })
          .expect(409)
      ).body.code,
    ).toBe('UNKNOWN_VERSION');
    await olga
      .post(`${resource(c.id)}/relationships`)
      .send({ toResourceId: a.id, type: 'implements' })
      .expect(201);

    const incoming = await mia
      .get(`${resource(b.id)}/relationships`)
      .query({ direction: 'incoming' })
      .expect(200);
    expect(incoming.body.items).toEqual([
      expect.objectContaining({
        direction: 'incoming',
        type: 'depends_on',
        other: expect.objectContaining({ id: a.id }),
      }),
    ]);
    const both = await mia.get(`${resource(b.id)}/relationships`).expect(200);
    expect(both.body.items).toHaveLength(2);

    const dependents = await mia
      .get(`${resource(b.id)}/dependents`)
      .expect(200);
    expect(dependents.body).toEqual({
      resourceId: b.id,
      depth: 3,
      truncated: false,
      items: [
        {
          resource: expect.objectContaining({ id: a.id }),
          distance: 1,
          type: 'depends_on',
          via: b.id,
        },
        {
          resource: expect.objectContaining({ id: c.id }),
          distance: 2,
          type: 'implements',
          via: a.id,
        },
      ],
    });
    expect(
      (
        await mia
          .get(`${resource(b.id)}/dependents`)
          .query({ depth: 1 })
          .expect(200)
      ).body.items,
    ).toHaveLength(1);

    await olga
      .delete(`${resource(a.id)}/relationships/${link.body.id}`)
      .expect(204);
    // Only its own outgoing links.
    await olga
      .delete(`${resource(b.id)}/relationships/${link.body.id}`)
      .expect(404);
    const types = (await outboxEvents(app)).map((event) => event.eventType);
    expect(
      types.filter((t) => t === 'knowledge-relationship.added'),
    ).toHaveLength(3);
    expect(types).toContain('knowledge-relationship.removed');
    // Deleting a never-published resource takes its links with it.
    await olga.delete(resource(c.id)).expect(204);
    expect(
      (await mia.get(`${resource(a.id)}/relationships`).expect(200)).body.items,
    ).toHaveLength(1);
  });

  it('supersedes a resource by another, which then only can be archived', async () => {
    const old = await published('Old travel policy');
    const replacement = await published('Travel policy 2027');
    const draft = await create('Not published');

    expect(
      (
        await olga
          .post(`${resource(old.id)}/supersede`)
          .send({ byResourceId: draft.id })
          .expect(409)
      ).body.code,
    ).toBe('UNKNOWN_RESOURCE');
    await mia
      .post(`${resource(old.id)}/supersede`)
      .send({ byResourceId: replacement.id })
      .expect(403);
    const superseded = await olga
      .post(`${resource(old.id)}/supersede`)
      .send({ byResourceId: replacement.id, reason: 'New year, new rules.' })
      .expect(200);
    expect(superseded.body).toMatchObject({
      status: 'superseded',
      supersededBy: replacement.id,
    });
    // Still readable.
    expect(superseded.body.publishedVersion).not.toBeNull();
    const again = await olga
      .post(`${resource(old.id)}/supersede`)
      .send({ byResourceId: replacement.id })
      .expect(200);
    expect(again.body.version).toBe(superseded.body.version);

    const withdrawn = await eventsOf('knowledge-version.withdrawn');
    expect(withdrawn.at(-1)?.payload).toMatchObject({
      reason: 'resource_superseded',
      version: { id: superseded.body.publishedVersion.id },
    });
    expect(
      (await eventsOf('knowledge-resource.superseded'))[0].payload,
    ).toMatchObject({
      supersededBy: replacement.id,
      withdrawnVersionId: superseded.body.publishedVersion.id,
    });
    const links = (
      await olga
        .get(`${resource(replacement.id)}/relationships`)
        .query({ direction: 'outgoing' })
        .expect(200)
    ).body.items;
    expect(links).toEqual([
      expect.objectContaining({ type: 'supersedes', toResourceId: old.id }),
    ]);
    // The link stays while it's superseded.
    await olga
      .delete(`${resource(replacement.id)}/relationships/${links[0].id}`)
      .expect(409);
    // No new version, no confirming; archiving still works.
    await olga
      .post(versions(old.id))
      .send({ content: '# Again\n' })
      .expect(409);
    await olga
      .post(`${resource(old.id)}/supersede`)
      .send({ byResourceId: draft.id })
      .expect(409);
    const archived = await olga
      .post(`${resource(old.id)}/archive`)
      .send({})
      .expect(200);
    expect(archived.body.status).toBe('archived');
    // Already withdrawn: archiving doesn't withdraw it again.
    expect(await eventsOf('knowledge-version.withdrawn')).toHaveLength(
      withdrawn.length,
    );
  });

  it('attaches files to a draft, kept in Loculus, counted in its checksum and carried into the next draft', async () => {
    const created = await create();
    const path = `${versions(created.id)}/${created.openVersion.id}`;
    const declared = await olga
      .post(`${path}/attachments`)
      .set('if-match', `"${created.openVersion.revision}"`)
      .send({
        fileName: 'rates.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1234,
        sha256: 'a'.repeat(64),
      })
      .expect(201);
    const { attachment, upload } = declared.body;
    expect(attachment).toMatchObject({
      versionId: created.openVersion.id,
      fileName: 'rates.pdf',
      status: 'pending',
      createdBy: { sub: OLGA.user },
    });
    expect(upload).toMatchObject({ method: 'PUT', url: expect.any(String) });
    expect(files.declared.get(attachment.fileId)).toMatchObject({
      organizationId: orgId,
      sha256: 'a'.repeat(64),
    });
    await mia
      .post(`${path}/attachments`)
      .send({
        fileName: 'x.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1,
        sha256: 'b'.repeat(64),
      })
      .expect(403);

    const before = (await olga.get(path).expect(200)).body;
    expect(before.attachments).toEqual([attachment]);
    expect(
      (await olga.post(`${path}/submit`).send({}).expect(409)).body.code,
    ).toBe('ATTACHMENTS_PENDING');
    expect(
      (
        await olga
          .get(`${path}/attachments/${attachment.id}/download`)
          .expect(409)
      ).body.code,
    ).toBe('NOT_READY');
    expect(
      (
        await olga
          .post(`${path}/attachments/${attachment.id}/complete`)
          .expect(409)
      ).body.code,
    ).toBe('UPLOAD_INCOMPLETE');

    files.uploaded.add(attachment.fileId);
    const ready = await olga
      .post(`${path}/attachments/${attachment.id}/complete`)
      .expect(200);
    expect(ready.body.status).toBe('ready');
    await olga
      .post(`${path}/attachments/${attachment.id}/complete`)
      .expect(200);
    const after = (await olga.get(path).expect(200)).body;
    expect(after.checksum).not.toBe(before.checksum);
    expect(after.revision).toBe(before.revision + 1);
    expect(
      (
        await mia
          .get(`${path}/attachments/${attachment.id}/download`)
          .expect(200)
      ).body,
    ).toEqual({ url: expect.any(String), expiresAt: expect.any(String) });

    const publishedVersion = await publish(created.id, created.openVersion.id);
    // Frozen once submitted.
    await olga.delete(`${path}/attachments/${attachment.id}`).expect(409);

    const next = await olga
      .post(versions(created.id))
      .send({ basedOnVersionId: publishedVersion.id })
      .expect(201);
    expect(next.body.checksum).toBe(publishedVersion.checksum);
    expect(next.body.attachments).toEqual([
      expect.objectContaining({ fileId: attachment.fileId, status: 'ready' }),
    ]);
    // Removed from the draft; the published version still has the file.
    const copy = next.body.attachments[0];
    await olga
      .delete(`${versions(created.id)}/${next.body.id}/attachments/${copy.id}`)
      .expect(204);
    const sweeper = app.get(KnowledgeFileSweeper);
    expect(await sweeper.sweep()).toBe(0);

    // A file nothing refers to any more is deleted in Loculus.
    const other = await create('Other policy');
    const otherPath = `${versions(other.id)}/${other.openVersion.id}`;
    const lonely = (
      await olga
        .post(`${otherPath}/attachments`)
        .send({
          fileName: 'map.png',
          contentType: 'image/png',
          sizeBytes: 10,
          sha256: 'c'.repeat(64),
        })
        .expect(201)
    ).body.attachment;
    await olga.delete(`${otherPath}/attachments/${lonely.id}`).expect(204);
    files.failRemoving = true;
    expect(await sweeper.sweep()).toBe(0);
    files.failRemoving = false;
    // Backed off: not yet, then later.
    expect(await sweeper.sweep()).toBe(0);
    expect(await sweeper.sweep(new Date(Date.now() + 3_600_000))).toBe(1);
    expect(files.removed).toEqual([lonely.fileId]);
  });

  it("turns an attachment into the draft's Markdown, replacing or appending", async () => {
    const created = await create();
    const path = `${versions(created.id)}/${created.openVersion.id}`;
    const attach = async (
      fileName: string,
      contentType: string,
      text: string,
      ready = true,
    ) => {
      const bytes = new TextEncoder().encode(text);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const { attachment } = (
        await olga
          .post(`${path}/attachments`)
          .send({ fileName, contentType, sizeBytes: bytes.length, sha256 })
          .expect(201)
      ).body;
      files.contents.set(attachment.fileId, bytes);
      if (ready) {
        files.uploaded.add(attachment.fileId);
        await olga
          .post(`${path}/attachments/${attachment.id}/complete`)
          .expect(200);
      }
      return attachment as { id: string; fileId: string };
    };

    const html = await attach(
      'travel.html',
      'text/html',
      '<h1>Travel</h1><p>Book <b>trains</b>. Mail ops@example.com.</p><script>x()</script>',
    );
    const notes = await attach('notes.txt', 'text/plain', 'Ask first.\n');
    const image = await attach('map.png', 'image/png', 'png');
    const pending = await attach('later.md', 'text/markdown', '# x', false);

    const current = (await olga.get(path).expect(200)).body;
    await olga
      .post(`${path}/attachments/${html.id}/convert`)
      .set('if-match', `"${current.revision - 1}"`)
      .send({})
      .expect(412);
    await mia
      .post(`${path}/attachments/${html.id}/convert`)
      .send({})
      .expect(403);
    const replaced = (
      await olga
        .post(`${path}/attachments/${html.id}/convert`)
        .set('if-match', `"${current.revision}"`)
        .send({})
        .expect(200)
    ).body;
    expect(replaced.content).toBe(
      '# Travel\n\nBook **trains**. Mail ops@example.com.',
    );
    expect(replaced.revision).toBe(current.revision + 1);
    expect(replaced.checksum).not.toBe(current.checksum);
    expect(replaced.attachments).toHaveLength(4);

    const appended = (
      await olga
        .post(`${path}/attachments/${notes.id}/convert`)
        .send({ mode: 'append' })
        .expect(200)
    ).body;
    expect(appended.content).toBe(
      '# Travel\n\nBook **trains**. Mail ops@example.com.\n\nAsk first.',
    );

    const unsupported = await olga
      .post(`${path}/attachments/${image.id}/convert`)
      .send({})
      .expect(409);
    expect(unsupported.body.code).toBe('UNSUPPORTED_FORMAT');
    expect(
      (
        await olga
          .post(`${path}/attachments/${pending.id}/convert`)
          .send({})
          .expect(409)
      ).body.code,
    ).toBe('NOT_READY');
    // Bytes that aren't what was attached are refused.
    files.contents.set(notes.fileId, new TextEncoder().encode('changed'));
    await olga
      .post(`${path}/attachments/${notes.id}/convert`)
      .send({})
      .expect(409);

    const audit = (await olga.get(`${resource(created.id)}/audit`).expect(200))
      .body.items as { action: string; changes: Record<string, unknown> }[];
    expect(
      audit
        .filter((entry) => entry.changes?.convertedFrom)
        .map((entry) => entry.changes.convertedFrom),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fileName: 'travel.html', mode: 'replace' }),
        expect.objectContaining({ fileName: 'notes.txt', mode: 'append' }),
      ]),
    );

    // Not on a version in review.
    await olga.post(`${path}/submit`).send({}).expect(409); // the pending attachment still blocks it
    await olga.delete(`${path}/attachments/${pending.id}`).expect(204);
    await olga.post(`${path}/submit`).send({}).expect(200);
    expect(
      (
        await olga
          .post(`${path}/attachments/${html.id}/convert`)
          .send({})
          .expect(409)
      ).body.code,
    ).toBe('NOT_A_DRAFT');
  });

  it("queues a deleted project's attachment files for Loculus and purges its resources", async () => {
    const projectId = polis.project(orgId);
    const created = (
      await admin
        .post(resources())
        .send({
          projectId,
          knowledgeType: 'runbook',
          title: 'Deploy the website',
          stewards: [{ role: 'owner', personId: OLGA.person }],
          content: 'Steps',
        })
        .expect(201)
    ).body;
    const kept = await create('Organization policy');
    const { attachment } = (
      await admin
        .post(`${versions(created.id)}/${created.openVersion.id}/attachments`)
        .send({
          fileName: 'steps.pdf',
          contentType: 'application/pdf',
          sizeBytes: 10,
          sha256: 'c'.repeat(64),
        })
        .expect(201)
    ).body;

    await app.get(EventInbox).receive('polis', {
      eventId: uuidv7(),
      eventType: 'project.deleted',
      schemaVersion: 1,
      aggregateId: projectId,
      aggregateVersion: 3,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: null,
      payload: { organizationId: orgId, projectId },
    } as DomainEvent);

    const db = app.get(DataSource);
    expect(
      await db.query('SELECT file_id FROM knowledge_file_deletions'),
    ).toEqual([{ file_id: attachment.fileId }]);
    expect(await db.query('SELECT id FROM knowledge_resources')).toEqual([
      { id: kept.id },
    ]);
    expect(
      await db.query(
        'SELECT count(*)::int AS n FROM knowledge_versions WHERE resource_id = $1',
        [created.id],
      ),
    ).toEqual([{ n: 0 }]);
    expect(
      await db.query('SELECT count(*)::int AS n FROM knowledge_attachments'),
    ).toEqual([{ n: 0 }]);
  });
});
