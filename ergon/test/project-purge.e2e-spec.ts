import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@ergon/core';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

// A deleted project's work (docs/deletion.md): Krepis's purge deletes its
// work items and, through the references Ergon declares, everything hanging
// off them; artifacts go when only the project's work links them.
describe('Project purge (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let owner: Client;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner'], { sub: 'owner-1' });
  });

  afterEach(async () => {
    await app.close();
  });

  const items = () => `/v1/organizations/${orgId}/work-items`;

  const createItem = async (title: string, inProject = true) =>
    (
      await owner
        .post(items())
        .send({ type: 'task', title, ...(inProject ? { projectId } : {}) })
        .expect(201)
    ).body.id as string;

  const link = (id: string, body: Record<string, unknown>) =>
    owner
      .post(`${items()}/${id}/artifacts`)
      .send({ role: 'output', ...body })
      .expect(201);

  const count = async (table: string): Promise<number> => {
    const [row]: { n: number }[] = await app
      .get(DataSource)
      .query(
        `SELECT count(*)::int AS n FROM ${table} WHERE organization_id = $1`,
        [orgId],
      );
    return row.n;
  };

  it("deletes the project's work and what hangs off it, keeping the rest", async () => {
    const first = await createItem('First');
    const second = await createItem('Second');
    const outside = await createItem('Outside', false);
    await owner
      .post(`${items()}/${first}/comments`)
      .send({ body: 'Looks good.' })
      .expect(201);
    await owner
      .post(`/v1/organizations/${orgId}/work-dependencies`)
      .send({ kind: 'blocks', fromWorkItemId: first, toWorkItemId: second })
      .expect(201);
    const shared = { kind: 'link', url: 'https://example.com/shared' };
    await link(first, { ...shared, title: 'Shared' });
    await link(outside, { ...shared, title: 'Shared' });
    await link(second, {
      kind: 'link',
      url: 'https://example.com/only-here',
      title: 'Only here',
    });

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

    const left: { id: string }[] = await app
      .get(DataSource)
      .query('SELECT id FROM work_items WHERE organization_id = $1', [orgId]);
    expect(left.map((row) => row.id)).toEqual([outside]);
    expect(await count('work_comments')).toBe(0);
    expect(await count('work_dependencies')).toBe(0);
    expect(await count('work_artifact_links')).toBe(1);
    const artifacts: { url: string }[] = await app
      .get(DataSource)
      .query('SELECT url FROM work_artifacts WHERE organization_id = $1', [
        orgId,
      ]);
    expect(artifacts).toEqual([{ url: 'https://example.com/shared' }]);
    const activity: { work_item_id: string }[] = await app
      .get(DataSource)
      .query(
        'SELECT DISTINCT work_item_id FROM work_activity WHERE organization_id = $1',
        [orgId],
      );
    expect(activity).toEqual([{ work_item_id: outside }]);

    const completed = (await outboxEvents(app)).filter(
      (event) => event.eventType === 'tenant-purge.completed',
    );
    expect(completed).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          organizationId: orgId,
          projectId,
          service: 'ergon',
        }),
      }),
    ]);
  });
});
