import { createHash } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import {
  exportColumnsSnapshot,
  exportOrganizationPart,
  seedRow,
} from '@aether-os/krepis/testing';

import { asTask, createApp } from './app.js';

const sha256 = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

// Loculus's part of an organization's export (docs/export.md):
// Polis's organization-export.requested, a part in the organization's files
// with its rows and no other organization's, no column named like a
// secret, and every exported column in a snapshot, so a new one shows in
// the pull request that adds it.
describe('Organization export (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    app = await createApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it("writes the organization's rows, and only its own", async () => {
    const organizationId = uuidv7();
    const ours = await seedRow(app, 'files', {
      organization_id: organizationId,
    });
    const theirs = await seedRow(app, 'files', { organization_id: uuidv7() });

    const part = await exportOrganizationPart(app, organizationId);

    expect(part.payload).toMatchObject({ organizationId, service: 'loculus' });
    const ids = (part.tables['files'] ?? []).map((row) => row.id);
    expect(ids).toEqual([ours]);
    expect(ids).not.toContain(theirs);
    expect(part.secretColumns).toEqual([]);
  });

  it("adds the organization's files' bytes in zips of their own", async () => {
    const organizationId = uuidv7();
    const projectId = uuidv7();
    const task = await asTask(app, organizationId, projectId);
    const path = `/v1/organizations/${organizationId}/projects/${projectId}/files`;
    const bytes = Buffer.from('# Notes\n\nWhat we decided.\n');
    const created = await task
      .post(path)
      .send({
        fileName: 'notes.md',
        contentType: 'text/markdown',
        sizeBytes: bytes.length,
        sha256: sha256(bytes),
      })
      .expect(201);
    const { file, upload } = created.body as {
      file: { id: string };
      upload: { url: string; headers: Record<string, string> };
    };
    const put = await fetch(upload.url, {
      method: 'PUT',
      body: new Uint8Array(bytes),
      headers: upload.headers,
    });
    expect(put.ok).toBe(true);
    await task.post(`${path}/${file.id}/complete`).expect(200);
    // A file never completed stays out.
    await task
      .post(path)
      .send({
        fileName: 'pending.txt',
        contentType: 'text/plain',
        sizeBytes: 1,
        sha256: sha256(Buffer.from('x')),
      })
      .expect(201);

    const part = await exportOrganizationPart(app, organizationId);

    expect(part.payload.files).toHaveLength(1);
    const [zip] = part.fileParts;
    expect(zip.fileName).toMatch(
      new RegExp(`^export-[0-9a-f-]{36}-loculus-files-1\\.zip$`),
    );
    const entry = `files/${projectId}/${file.id}/notes.md`;
    expect(Buffer.from(zip.entries[entry]).toString()).toBe(bytes.toString());
    expect(zip.manifest).toMatchObject({
      format: 1,
      service: 'loculus',
      organizationId,
      part: 1,
      files: [
        {
          path: entry,
          fileId: file.id,
          projectId,
          fileName: 'notes.md',
          contentType: 'text/markdown',
          sizeBytes: bytes.length,
          sha256: sha256(bytes),
        },
      ],
      missing: [],
    });

    // The next export leaves the first's parts out of its file bytes.
    const again = await exportOrganizationPart(app, organizationId);
    const paths = again.fileParts.flatMap((zip) =>
      Object.keys(zip.entries).filter((name) => name !== 'manifest.json'),
    );
    expect(paths).toEqual([entry]);
  });

  it('exports the columns in the snapshot', async () => {
    await expect(await exportColumnsSnapshot(app)).toMatchFileSnapshot(
      './export-columns.snap',
    );
  });
});
