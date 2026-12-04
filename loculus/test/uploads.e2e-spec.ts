import { createHash, randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

import { ObjectStorage, PendingFileSweeper } from '@loculus/files';

import { asMember, asTask, createApp, type Client } from './app.js';
import { FakePolis } from './fake-polis.js';

const BYTES = Buffer.from('Hello, World!\n');
const DECLARATION = {
  fileName: 'hello.txt',
  contentType: 'text/plain',
  sizeBytes: BYTES.length,
  sha256: createHash('sha256').update(BYTES).digest('hex'),
};

const put = (upload: { url: string; headers: Record<string, string> }) =>
  fetch(upload.url, { method: 'PUT', body: BYTES, headers: upload.headers });

const HOUR_MS = 3_600_000;

describe('Uploads and Polis, and the sweep of pending files (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let projectId: string;
  let task: Client;
  let files: string;

  beforeEach(async () => {
    polis = new FakePolis();
    app = await createApp(undefined, polis);
    orgId = randomUUID();
    projectId = randomUUID();
    task = await asTask(app, orgId, projectId);
    files = `/v1/organizations/${orgId}/projects/${projectId}/files`;
  });

  afterEach(async () => {
    await app.close();
  });

  it('refuses uploads in a suspended organization, and keeps its files readable', async () => {
    const { file, upload } = (
      await task.post(files).send(DECLARATION).expect(201)
    ).body;
    expect((await put(upload)).status).toBe(200);
    await task.post(`${files}/${file.id}/complete`).expect(200);
    const pending = (await task.post(files).send(DECLARATION).expect(201)).body
      .file;

    polis.suspended.add(orgId);

    const declared = await task.post(files).send(DECLARATION).expect(409);
    expect(declared.body.code).toBe('ORGANIZATION_SUSPENDED');
    const renewed = await task.get(`${files}/${pending.id}/upload`).expect(409);
    expect(renewed.body.code).toBe('ORGANIZATION_SUSPENDED');
    const completed = await task
      .post(`${files}/${pending.id}/complete`)
      .expect(409);
    expect(completed.body.code).toBe('ORGANIZATION_SUSPENDED');

    // Reading, downloading and deleting go on; completing what's already
    // available is still answered.
    await task.post(`${files}/${file.id}/complete`).expect(200);
    await task.get(`${files}/${file.id}/download`).expect(200);
    await task.delete(`${files}/${pending.id}`).expect(204);
  });

  it('refuses uploads in an archived project, and in one Polis does not know', async () => {
    const pending = (await task.post(files).send(DECLARATION).expect(201)).body
      .file;

    polis.archived.add(projectId);
    const declared = await task.post(files).send(DECLARATION).expect(409);
    expect(declared.body.code).toBe('PROJECT_ARCHIVED');
    const renewed = await task.get(`${files}/${pending.id}/upload`).expect(409);
    expect(renewed.body.code).toBe('PROJECT_ARCHIVED');

    const unknownProject = randomUUID();
    polis.unknown.add(unknownProject);
    const member = await asMember(app, orgId, ['admin']);
    await member
      .post(`/v1/organizations/${orgId}/projects/${unknownProject}/files`)
      .send(DECLARATION)
      .expect(404);
  });

  it('deletes files left pending past the TTL, with what was uploaded for them', async () => {
    const storage = app.get(ObjectStorage);
    const sweeper = app.get(PendingFileSweeper);

    // Uploaded but never completed.
    const uploaded = (await task.post(files).send(DECLARATION).expect(201))
      .body;
    expect((await put(uploaded.upload)).status).toBe(200);
    // Never uploaded at all.
    const declared = (await task.post(files).send(DECLARATION).expect(201)).body
      .file;
    // Completed: never swept.
    const done = (await task.post(files).send(DECLARATION).expect(201)).body;
    expect((await put(done.upload)).status).toBe(200);
    await task.post(`${files}/${done.file.id}/complete`).expect(200);

    // Within the TTL (24 hours by default), nothing goes.
    expect(await sweeper.sweep(new Date(Date.now() + 23 * HOUR_MS))).toBe(0);

    expect(await sweeper.sweep(new Date(Date.now() + 25 * HOUR_MS))).toBe(2);
    await task.get(`${files}/${uploaded.file.id}`).expect(404);
    await task.get(`${files}/${declared.id}`).expect(404);
    expect(
      await storage.inspect(
        `orgs/${orgId}/projects/${projectId}/files/${uploaded.file.id}`,
      ),
    ).toBeNull();
    await task.get(`${files}/${done.file.id}/download`).expect(200);

    // Nothing left to sweep.
    expect(await sweeper.sweep(new Date(Date.now() + 25 * HOUR_MS))).toBe(0);
  });
});
