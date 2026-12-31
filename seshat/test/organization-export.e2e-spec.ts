import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import {
  exportColumnsSnapshot,
  exportOrganizationPart,
  seedRow,
} from '@aether-os/krepis/testing';

import { createApp } from './app.js';

// Seshat's part of an organization's export (docs/export.md):
// Polis's organization-export.requested, a part in the organization's files
// with its rows and no other organization's, no column named like a
// secret, and every exported column in a snapshot, so a new one shows in
// the pull request that adds it.
describe('Organization export (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    ({ app } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it("writes the organization's rows, and only its own", async () => {
    const organizationId = uuidv7();
    const ours = await seedRow(app, 'knowledge_items', {
      organization_id: organizationId,
      project_id: uuidv7(),
    });
    const theirs = await seedRow(app, 'knowledge_items', {
      organization_id: uuidv7(),
      project_id: uuidv7(),
    });

    const part = await exportOrganizationPart(app, organizationId);

    expect(part.payload).toMatchObject({ organizationId, service: 'seshat' });
    const ids = (part.tables['knowledge_items'] ?? []).map((row) => row.id);
    expect(ids).toEqual([ours]);
    expect(ids).not.toContain(theirs);
    expect(part.secretColumns).toEqual([]);
  });

  it('exports the columns in the snapshot', async () => {
    await expect(await exportColumnsSnapshot(app)).toMatchFileSnapshot(
      './export-columns.snap',
    );
  });
});
