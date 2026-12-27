import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { createApp } from './app.js';
import { asMember, asOwner, type Client, foundOrganization } from './auth.js';
import { outboxEvents } from './outbox.js';

// Deleting a project (docs/deletion.md): archived first, people only, no
// grace period; Polis's own rows go at once and `project.deleted` tells the
// other services.
describe('Project deletion (e2e)', () => {
  let app: INestApplication<App>;
  let orgId: string;
  let owner: Client;
  let base: string;

  beforeEach(async () => {
    app = await createApp();
    orgId = (await foundOrganization(app, 'acme')).id;
    owner = await asOwner(app, orgId);
    base = `/v1/organizations/${orgId}/projects`;
  });

  afterEach(async () => {
    await app.close();
  });

  async function projectWithMember(): Promise<string> {
    const id = (
      await owner
        .post(base)
        .send({ name: 'App', slug: 'app', description: '' })
        .expect(201)
    ).body.id as string;
    await owner
      .post(`/v1/organizations/${orgId}/memberships`)
      .send({ subjectType: 'user', subject: 'user-2', roles: ['member'] })
      .expect(201);
    await owner
      .post(`${base}/${id}/memberships`)
      .send({ subjectType: 'user', subject: 'user-2', role: 'editor' })
      .expect(201);
    return id;
  }

  it('deletes an archived project and its memberships, and says so', async () => {
    const id = await projectWithMember();

    await owner
      .delete(`${base}/${id}`)
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('PROJECT_NOT_ARCHIVED'));

    const archived = await owner.post(`${base}/${id}/archive`).expect(200);
    await owner
      .delete(`${base}/${id}`)
      .set('if-match', `"${archived.body.version - 1}"`)
      .expect(412);
    await owner
      .delete(`${base}/${id}`)
      .set('if-match', `"${archived.body.version}"`)
      .expect(204);

    await owner.get(`${base}/${id}`).expect(404);
    await owner.delete(`${base}/${id}`).expect(404);
    const memberships: unknown[] = await app
      .get(DataSource)
      .query('SELECT id FROM project_memberships WHERE project_id = $1', [id]);
    expect(memberships).toEqual([]);

    const deleted = (await outboxEvents(app)).filter(
      (event) => event.eventType === 'project.deleted',
    );
    expect(deleted).toEqual([
      expect.objectContaining({
        aggregateId: id,
        aggregateVersion: archived.body.version + 1,
        organizationId: orgId,
        projectId: id,
        payload: { organizationId: orgId, projectId: id },
      }),
    ]);

    // The slug is free again.
    await owner
      .post(base)
      .send({ name: 'App', slug: 'app', description: '' })
      .expect(201);
  });

  it('is for people with project:manage only', async () => {
    const id = await projectWithMember();
    await owner.post(`${base}/${id}/archive`).expect(200);

    const admin = await asMember(app, orgId, ['admin'], {
      sub: 'sa-1',
      subType: 'service_account',
    });
    await admin.delete(`${base}/${id}`).expect(403);
    const editor = await asMember(app, orgId, ['member'], {
      sub: 'user-2',
      projectRoles: { [id]: 'editor' },
    });
    await editor.delete(`${base}/${id}`).expect(403);

    await owner.get(`${base}/${id}`).expect(200);
  });
});
