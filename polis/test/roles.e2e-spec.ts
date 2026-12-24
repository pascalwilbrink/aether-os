import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { createApp } from './app.js';
import { asUser } from './auth.js';

describe('Roles (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    app = await createApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('reads out the fixed roles and permissions to anyone signed in', async () => {
    const { body } = await (await asUser(app)).get('/v1/roles').expect(200);
    expect(body.organizationRoles).toHaveLength(4);
    expect(body.projectRoleCaps).toContainEqual({
      organizationRole: 'member',
      highestProjectRole: 'approver',
    });
    expect(body.permissions).toContainEqual({
      name: 'task:approve',
      scope: 'project',
      description: expect.any(String),
      roles: ['admin', 'approver'],
      peopleOnly: true,
      inSessions: false,
    });
  });

  it('needs a token', async () => {
    await request(app.getHttpServer()).get('/v1/roles').expect(401);
  });
});
