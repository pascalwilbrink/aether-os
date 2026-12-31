import { readFile } from 'node:fs/promises';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { unzipSync } from 'fflate';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import {
  configureHttpApp,
  EventConsumer,
  EventInbox,
  OrganizationFiles,
  TenantExporter,
  type OrganizationFileToUpload,
} from '@polis/core';
import { OrganizationDeletionPoller } from '@polis/organizations/organization-deletion.poller.js';
import { OrganizationExportWorker } from '@polis/organizations/exports/organization-export.worker.js';

import { AppModule } from '../src/app.module.js';
import { asMember, asOwner, foundOrganization } from './auth.js';
import { resetDatabase } from './database.js';
import { outboxEvents } from './outbox.js';

const OWNER = '0193a1b2-c3d4-7e5f-8a9b-50000000000a';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Loculus's organization files, in memory. */
class FakeFiles extends OrganizationFiles {
  readonly configured = true;
  readonly kept = new Map<
    string,
    { organizationId: string; file: OrganizationFileToUpload; bytes: Buffer }
  >();
  readonly removed: string[] = [];
  private next = 0;

  async upload(organizationId: string, file: OrganizationFileToUpload) {
    const id = `0193a1b2-c3d4-7e5f-8a9b-6${String(this.next++).padStart(11, '0')}`;
    this.kept.set(id, {
      organizationId,
      file,
      bytes: await readFile(file.path),
    });
    return id;
  }

  download(_organizationId: string, fileId: string) {
    return Promise.resolve({
      url: `https://files.test/${fileId}`,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
  }

  remove(_organizationId: string, fileId: string) {
    this.removed.push(fileId);
    this.kept.delete(fileId);
    return Promise.resolve();
  }
}

// Exporting an organization's data (docs/export.md): owners ask, Polis writes
// its own part and waits for the others, then the manifest; downloads,
// failures, timeouts, expiry and the organization's deletion.
describe('Organization exports (e2e)', () => {
  let app: INestApplication<App>;
  let files: FakeFiles;

  beforeEach(async () => {
    files = new FakeFiles();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OrganizationFiles)
      .useValue(files)
      .compile();
    app = configureHttpApp(moduleRef.createNestApplication({ logger: false }));
    await app.init();
    await app.get(EventConsumer).ready();
    await resetDatabase(app);
  });

  afterEach(async () => {
    await app.close();
  });

  const worker = () => app.get(OrganizationExportWorker);

  const agoraPart = (
    exportId: string,
    organizationId: string,
    eventId: string,
    fileId = '0193a1b2-c3d4-7e5f-8a9b-700000000001',
    extra: Record<string, unknown> = {},
  ) =>
    app.get(EventInbox).receive('agora', {
      eventId,
      eventType: 'tenant-export.completed',
      schemaVersion: 1,
      occurredAt: new Date(),
      organizationId,
      projectId: null,
      aggregateId: exportId,
      aggregateVersion: 1,
      actor: null,
      payload: {
        exportId,
        organizationId,
        service: 'agora',
        fileId,
        fileName: `export-${exportId}-agora.zip`,
        sha256: 'a'.repeat(64),
        sizeBytes: 100,
        tables: [{ table: 'agents', rows: 2 }],
        ...extra,
      },
    } as never);

  async function requestExport(organizationId: string, key = 'first') {
    const owner = await asOwner(app, organizationId, OWNER);
    const res = await owner
      .post(`/v1/organizations/${organizationId}/exports`)
      .set('idempotency-key', key)
      .expect(201);
    return { owner, exportId: res.body.id as string, body: res.body };
  }

  it("exports Polis's part, waits for the others, and offers the whole", async () => {
    const org = await foundOrganization(app, 'acme', OWNER);
    await app.get(DataSource).query(
      `INSERT INTO users (id, display_name, email, status, email_verified, created_at, received_at, version)
       VALUES ($1, 'Ada Lovelace', 'ada@example.test', 'active', true, now(), now(), 1)`,
      [OWNER],
    );
    const { owner, exportId, body } = await requestExport(org.id);
    expect(body).toMatchObject({
      status: 'requested',
      requestedBy: OWNER,
      parts: [
        { service: 'agora', status: 'pending' },
        { service: 'polis', status: 'pending' },
      ],
    });
    // The same key again is the same export; another while it runs is refused.
    const repeated = await owner
      .post(`/v1/organizations/${org.id}/exports`)
      .set('idempotency-key', 'first')
      .expect(200);
    expect(repeated.body.id).toBe(exportId);
    await owner
      .post(`/v1/organizations/${org.id}/exports`)
      .set('idempotency-key', 'second')
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('EXPORT_IN_PROGRESS'));

    await worker().tick();
    const [[partId, part]] = [...files.kept];
    expect(part.file.fileName).toBe(`export-${exportId}-polis.zip`);
    const zip = unzipSync(new Uint8Array(part.bytes));
    const lines = (name: string) =>
      new TextDecoder()
        .decode(zip[name])
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines('organizations.jsonl')).toEqual([
      expect.objectContaining({ id: org.id, slug: 'acme' }),
    ]);
    expect(lines('memberships.jsonl')).toEqual([
      expect.objectContaining({ subject: OWNER, roles: ['owner'] }),
    ]);
    expect(lines('members.jsonl')).toEqual([
      expect.objectContaining({
        subject: OWNER,
        displayName: 'Ada Lovelace',
        email: 'ada@example.test',
      }),
    ]);
    // Never its own export rows, nor Polis's copy of users as a table.
    expect(Object.keys(zip)).not.toContain('organization_exports.jsonl');
    expect(Object.keys(zip)).not.toContain('users.jsonl');

    let state = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}`)
      .expect(200);
    expect(state.body.status).toBe('requested');
    expect(state.body.parts[1]).toMatchObject({
      service: 'polis',
      status: 'completed',
      sha256: part.file.sha256,
    });

    await agoraPart(exportId, org.id, '0193a1b2-c3d4-7e5f-8a9b-800000000001');
    await worker().tick();
    state = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}`)
      .expect(200);
    expect(state.body).toMatchObject({
      status: 'ready',
      readyAt: expect.any(String),
      expiresAt: expect.any(String),
    });
    const manifest = [...files.kept.values()].find((kept) =>
      kept.file.fileName.endsWith('manifest.json'),
    )!;
    expect(JSON.parse(manifest.bytes.toString('utf8'))).toMatchObject({
      format: 1,
      exportId,
      organizationSlug: 'acme',
      parts: [
        { service: 'agora', tables: [{ table: 'agents', rows: 2 }] },
        { service: 'polis', sha256: part.file.sha256 },
      ],
    });

    const download = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}/download`)
      .expect(200);
    expect(download.body.manifest.url).toMatch(/^https:\/\/files\.test\//);
    expect(
      download.body.parts.map((p: { service: string }) => p.service),
    ).toEqual(['agora', 'polis']);
    expect(download.body.parts[1].url).toBe(`https://files.test/${partId}`);

    // A redelivered request written again: the second file is deleted.
    await agoraPart(
      exportId,
      org.id,
      '0193a1b2-c3d4-7e5f-8a9b-800000000002',
      '0193a1b2-c3d4-7e5f-8a9b-700000000002',
    );
    await worker().tick();
    expect(files.removed).toEqual(['0193a1b2-c3d4-7e5f-8a9b-700000000002']);

    // Seven days on, its files go and it's expired.
    await worker().tick(new Date(Date.now() + 8 * DAY_MS));
    state = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}`)
      .expect(200);
    expect(state.body.status).toBe('expired');
    expect(files.removed).toEqual(
      expect.arrayContaining([partId, '0193a1b2-c3d4-7e5f-8a9b-700000000001']),
    );
    await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}/download`)
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('EXPORT_NOT_READY'));

    const types = (await outboxEvents(app)).map((event) => event.eventType);
    expect(types).toEqual(
      expect.arrayContaining([
        'organization-export.requested',
        'organization-export.ready',
        'organization-export.downloaded',
        'organization-export.expired',
      ]),
    );
    const list = await owner
      .get(`/v1/organizations/${org.id}/exports`)
      .expect(200);
    expect(list.body.items.map((item: { id: string }) => item.id)).toEqual([
      exportId,
    ]);
  });

  it("offers a part's zips of file bytes with it, and deletes them with it", async () => {
    const org = await foundOrganization(app, 'acme', OWNER);
    const { owner, exportId } = await requestExport(org.id);
    const zip = {
      fileId: '0193a1b2-c3d4-7e5f-8a9b-700000000009',
      fileName: `export-${exportId}-agora-files-1.zip`,
      sha256: 'b'.repeat(64),
      sizeBytes: 5000,
    };
    await agoraPart(
      exportId,
      org.id,
      '0193a1b2-c3d4-7e5f-8a9b-800000000009',
      undefined,
      { files: [zip] },
    );
    await worker().tick();
    const state = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}`)
      .expect(200);
    expect(state.body.status).toBe('ready');
    expect(state.body.parts[0]).toMatchObject({
      service: 'agora',
      files: [{ fileName: zip.fileName, sha256: zip.sha256, sizeBytes: 5000 }],
    });
    expect(state.body.sizeBytes).toBeGreaterThan(5100);
    const manifest = [...files.kept.values()].find((kept) =>
      kept.file.fileName.endsWith('manifest.json'),
    )!;
    expect(JSON.parse(manifest.bytes.toString('utf8')).parts[0]).toMatchObject({
      service: 'agora',
      files: [{ fileName: zip.fileName }],
    });
    const download = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}/download`)
      .expect(200);
    expect(
      download.body.parts.map((p: { fileName: string }) => p.fileName),
    ).toEqual([
      `export-${exportId}-agora.zip`,
      zip.fileName,
      `export-${exportId}-polis.zip`,
    ]);
    expect(download.body.parts[1]).toMatchObject({
      service: 'agora',
      url: `https://files.test/${zip.fileId}`,
    });

    await worker().tick(new Date(Date.now() + 8 * DAY_MS));
    expect(files.removed).toEqual(
      expect.arrayContaining([
        zip.fileId,
        '0193a1b2-c3d4-7e5f-8a9b-700000000001',
      ]),
    );
  });

  it('fails when a service fails its part, and deletes the parts kept', async () => {
    const org = await foundOrganization(app, 'acme', OWNER);
    const { owner, exportId } = await requestExport(org.id);
    await worker().tick();
    const [polisPart] = [...files.kept.keys()];
    await app.get(EventInbox).receive('agora', {
      eventId: '0193a1b2-c3d4-7e5f-8a9b-800000000003',
      eventType: 'tenant-export.failed',
      schemaVersion: 1,
      occurredAt: new Date(),
      organizationId: org.id,
      projectId: null,
      aggregateId: exportId,
      aggregateVersion: 1,
      actor: null,
      payload: {
        exportId,
        organizationId: org.id,
        service: 'agora',
        reason: 'too-large',
      },
    } as never);
    const state = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}`)
      .expect(200);
    expect(state.body).toMatchObject({
      status: 'failed',
      failureReason: 'part-failed',
    });
    expect(state.body.parts[0]).toMatchObject({
      service: 'agora',
      status: 'failed',
      reason: 'too-large',
    });
    await worker().tick();
    expect(files.removed).toEqual([polisPart]);
    const failed = (await outboxEvents(app)).find(
      (event) => event.eventType === 'organization-export.failed',
    );
    expect(failed?.payload).toMatchObject({
      reason: 'part-failed',
      services: ['agora'],
    });
    // Another can be asked for now.
    await owner
      .post(`/v1/organizations/${org.id}/exports`)
      .set('idempotency-key', 'again')
      .expect(201);
  });

  it("times out when a service doesn't answer", async () => {
    const org = await foundOrganization(app, 'acme', OWNER);
    const { owner, exportId } = await requestExport(org.id);
    await worker().tick();
    await worker().tick(new Date(Date.now() + 25 * 60 * 60 * 1000));
    const state = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}`)
      .expect(200);
    expect(state.body).toMatchObject({
      status: 'failed',
      failureReason: 'timed-out',
    });
    expect(state.body.parts[0]).toMatchObject({
      service: 'agora',
      reason: 'timed-out',
    });
  });

  it("is cancelled when the organization is deleted, and isn't asked after", async () => {
    const org = await foundOrganization(app, 'acme', OWNER);
    const { owner, exportId } = await requestExport(org.id);
    await owner
      .post(`/v1/organizations/${org.id}/delete`)
      .send({ confirmSlug: 'acme' })
      .expect(200);
    await app
      .get(OrganizationDeletionPoller)
      .tick(new Date(Date.now() + 31 * DAY_MS));
    const state = await owner
      .get(`/v1/organizations/${org.id}/exports/${exportId}`)
      .expect(200);
    expect(state.body).toMatchObject({
      status: 'cancelled',
      failureReason: 'organization-deleted',
    });
    await owner
      .post(`/v1/organizations/${org.id}/exports`)
      .set('idempotency-key', 'late')
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('ORGANIZATION_DELETED'));
  });

  it('is for owners who are people, signed in recently, with a key', async () => {
    const org = await foundOrganization(app, 'acme', OWNER);
    const admin = await asMember(app, org.id, ['admin'], { sub: 'user-2' });
    await admin
      .post(`/v1/organizations/${org.id}/exports`)
      .set('idempotency-key', 'x')
      .expect(403);
    await admin.get(`/v1/organizations/${org.id}/exports`).expect(403);
    const robot = await asMember(app, org.id, ['owner'], {
      sub: 'robot',
      subType: 'service_account',
    });
    await robot
      .post(`/v1/organizations/${org.id}/exports`)
      .set('idempotency-key', 'x')
      .expect(403);
    const owner = await asOwner(app, org.id, OWNER);
    await owner
      .post(`/v1/organizations/${org.id}/exports`)
      .expect(400)
      .expect((res) => expect(res.body.code).toBe('VALIDATION_FAILED'));
  });

  // The schema test (docs/export.md, Security): every column Polis exports,
  // in a snapshot, so a new one shows in the pull request that adds it; and
  // nothing that looks like a secret.
  it('exports these columns, and none that look secret', async () => {
    const plan = await app.get(TenantExporter).plan();
    const columns = Object.fromEntries(
      plan.map((table) => [table.table, table.columns]),
    );
    for (const table of plan) {
      expect(table.leftOut, table.table).toEqual([]);
    }
    await expect(`${JSON.stringify(columns, null, 2)}\n`).toMatchFileSnapshot(
      './export-columns.snap',
    );
  });
});
