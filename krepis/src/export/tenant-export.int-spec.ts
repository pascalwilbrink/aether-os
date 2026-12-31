import 'reflect-metadata';

import { readFile } from 'node:fs/promises';

import { Injectable, type INestApplicationContext } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { unzipSync } from 'fflate';
import { DataSource } from 'typeorm';
import { inject } from 'vitest';

import { postgresOptions } from '../database/postgres.js';
import { createTransactionalDataSource } from '../database/transactional.js';
import { EventInbox } from '../event/event-inbox.js';
import { EventsModule } from '../event/events.module.js';
import { InboxMessageEntity } from '../event/inbox-message.entity.js';
import { OnDomainEvent } from '../event/on-domain-event.js';
import { OutboxMessageEntity } from '../event/outbox-message.entity.js';
import {
  OrganizationFiles,
  OrganizationFilesError,
  type OrganizationFileToUpload,
} from './organization-files.js';
import {
  TENANT_EXPORT,
  TENANT_EXPORT_EVENTS,
  TENANT_EXPORT_SUBSCRIPTIONS,
  type TenantExportRun,
} from './tenant-export.js';
import { TenantExportModule } from './tenant-export.module.js';
import { TenantExporter } from './tenant-exporter.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-00000000000a';
const OTHER = '0193a1b2-c3d4-7e5f-8a9b-00000000000b';
const EXPORT = '0193a1b2-c3d4-7e5f-8a9b-30000000000a';

/** Keeps uploads in memory; `failNext` refuses the next one. */
class MemoryFiles extends OrganizationFiles {
  readonly configured = true;
  readonly kept = new Map<
    string,
    { bytes: Buffer; file: OrganizationFileToUpload }
  >();
  failNext: OrganizationFilesError | undefined;

  async upload(_org: string, file: OrganizationFileToUpload): Promise<string> {
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = undefined;
      throw error;
    }
    const id = `0193a1b2-c3d4-7e5f-8a9b-4000000000${String(this.kept.size).padStart(2, '0')}`;
    this.kept.set(id, { bytes: await readFile(file.path), file });
    return id;
  }
  download(): Promise<{ url: string; expiresAt: string }> {
    return Promise.resolve({ url: 'https://files.test/x', expiresAt: '' });
  }
  remove(): Promise<void> {
    return Promise.resolve();
  }
}

@Injectable()
class MembersHook {
  @OnDomainEvent(TENANT_EXPORT)
  onExport(run: TenantExportRun): void {
    run.add('members', [{ sub: 'u-1', name: 'Ada' }]);
  }
}

describe('TenantExportModule (Postgres)', () => {
  let app: INestApplicationContext;
  let db: DataSource;
  const files = new MemoryFiles();

  beforeEach(async () => {
    files.kept.clear();
    app = await (
      await Test.createTestingModule({
        imports: [
          TypeOrmModule.forRootAsync({
            useFactory: () => ({
              ...postgresOptions({
                url: inject('databaseUrl'),
                entities: [OutboxMessageEntity, InboxMessageEntity],
              }),
              synchronize: true,
              dropSchema: true,
            }),
            dataSourceFactory: async (options) =>
              createTransactionalDataSource(options!),
          }),
          EventsModule.forRoot({
            service: 'test',
            publish: [...TENANT_EXPORT_EVENTS],
            subscribe: { polis: [...TENANT_EXPORT_SUBSCRIPTIONS] },
          }),
          TenantExportModule.forRoot({
            options: {
              exclude: ['kept_apart'],
              tableColumns: [
                { table: 'org_copies', column: 'id', tenant: 'organization' },
              ],
              references: [
                {
                  child: 'events',
                  childColumns: ['task_id'],
                  parent: 'tasks',
                  parentColumns: ['id'],
                },
              ],
              exportExclude: [
                { table: 'tasks', columns: ['brief'] },
                { table: 'caches' },
              ],
              exportInclude: [{ table: 'tasks', column: 'token_count' }],
            },
            files: () => files,
          }),
        ],
        providers: [MembersHook],
      }).compile()
    ).init();
    db = app.get(DataSource);
    await db.query(`
      CREATE TABLE org_copies (id uuid PRIMARY KEY, name text);
      CREATE TABLE events (id serial PRIMARY KEY, task_id uuid NOT NULL);
      CREATE TABLE tasks (id uuid PRIMARY KEY, organization_id uuid NOT NULL,
                          brief text, api_key_hash text, token_count int,
                          created_at timestamptz NOT NULL, data bytea);
      CREATE TABLE notes (id serial PRIMARY KEY, task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE);
      CREATE TABLE kept_apart (id serial PRIMARY KEY, organization_id uuid NOT NULL);
      CREATE TABLE caches (id serial PRIMARY KEY, organization_id uuid NOT NULL);
    `);
    const task = (n: number) =>
      `0193a1b2-c3d4-7e5f-8a9b-1000000000${String(n).padStart(2, '0')}`;
    // More than one batch of the organization's tasks.
    await db.query(
      `INSERT INTO tasks
         SELECT ('0193a1b2-c3d4-7e5f-8a9b-' || lpad(n::text, 12, '0'))::uuid, $1,
                'secret plan', 'abc', n, '2026-12-31T12:00:00+01:00', '\\x01ff'
           FROM generate_series(1000, 2203) n`,
      [ORG],
    );
    await db.query(
      `INSERT INTO tasks VALUES ($1, $2, 'x', 'y', 1, now(), NULL), ($3, $4, 'z', 'w', 2, now(), NULL)`,
      [task(1), ORG, task(2), OTHER],
    );
    await db.query(`INSERT INTO notes (task_id) VALUES ($1), ($2)`, [
      task(1),
      task(2),
    ]);
    await db.query(`INSERT INTO kept_apart (organization_id) VALUES ($1)`, [
      ORG,
    ]);
    await db.query(`INSERT INTO caches (organization_id) VALUES ($1)`, [ORG]);
    await db.query(
      `INSERT INTO org_copies VALUES ($1, 'Acme'), ($2, 'Other')`,
      [ORG, OTHER],
    );
    await db.query(`INSERT INTO events (task_id) VALUES ($1), ($2)`, [
      task(1),
      task(2),
    ]);
  });

  afterEach(async () => {
    await app?.close();
  });

  const request = (eventId = '0193a1b2-c3d4-7e5f-8a9b-200000000001') => ({
    eventId,
    eventType: 'organization-export.requested',
    schemaVersion: 1,
    occurredAt: new Date(),
    organizationId: ORG,
    projectId: null,
    aggregateId: EXPORT,
    aggregateVersion: 1,
    actor: null,
    payload: { exportId: EXPORT, organizationId: ORG, requestedBy: 'u-1' },
  });

  const lines = (text: string) =>
    text
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  it('plans the rows the purge would delete, without secrets', async () => {
    const plan = await app.get(TenantExporter).plan();
    expect(plan.map((table) => table.table)).toEqual([
      'events',
      'notes',
      'org_copies',
      'tasks',
    ]);
    expect(plan.find((table) => table.table === 'tasks')).toMatchObject({
      columns: ['id', 'organization_id', 'token_count', 'created_at', 'data'],
      leftOut: ['brief', 'api_key_hash'],
    });
  });

  it("writes the organization's part into its files and tells Polis", async () => {
    await app.get(EventInbox).receive('polis', request() as never);

    expect(files.kept.size).toBe(1);
    const [[fileId, { bytes, file }]] = [...files.kept];
    expect(file).toMatchObject({
      fileName: `export-${EXPORT}-test.zip`,
      contentType: 'application/zip',
      sizeBytes: bytes.byteLength,
    });
    const zip = unzipSync(new Uint8Array(bytes));
    const text = (name: string) => new TextDecoder().decode(zip[name]);
    expect(Object.keys(zip).sort()).toEqual([
      'events.jsonl',
      'manifest.json',
      'members.jsonl',
      'notes.jsonl',
      'org_copies.jsonl',
      'tasks.jsonl',
    ]);
    const tasks = lines(text('tasks.jsonl'));
    expect(tasks).toHaveLength(1205);
    expect(new Set(tasks.map((row) => row.id)).size).toBe(1205);
    expect(tasks[0]).toEqual({
      id: '0193a1b2-c3d4-7e5f-8a9b-000000001000',
      organization_id: ORG,
      token_count: 1000,
      created_at: '2026-12-31T11:00:00+00:00',
      data: '\\x01ff',
    });
    expect(lines(text('notes.jsonl'))).toHaveLength(1);
    expect(lines(text('events.jsonl'))).toHaveLength(1);
    expect(lines(text('org_copies.jsonl'))).toEqual([
      { id: ORG, name: 'Acme' },
    ]);
    expect(lines(text('members.jsonl'))).toEqual([{ sub: 'u-1', name: 'Ada' }]);
    const manifest = JSON.parse(text('manifest.json')) as Record<
      string,
      unknown
    >;
    expect(manifest).toMatchObject({
      format: 1,
      service: 'test',
      exportId: EXPORT,
      organizationId: ORG,
      extras: [{ name: 'members', rows: 1 }],
    });
    expect(manifest.tables).toContainEqual({
      table: 'tasks',
      columns: ['id', 'organization_id', 'token_count', 'created_at', 'data'],
      leftOut: ['brief', 'api_key_hash'],
      rows: 1205,
    });

    const [completed] = await db.getRepository(OutboxMessageEntity).find();
    expect(completed).toMatchObject({
      routingKey: 'tenant-export.completed',
      message: {
        organizationId: ORG,
        payload: {
          exportId: EXPORT,
          service: 'test',
          fileId,
          sha256: file.sha256,
          sizeBytes: bytes.byteLength,
        },
      },
    });
  });

  it('fails the part when Loculus refuses it for good, and tries again when it can come back', async () => {
    files.failNext = new OrganizationFilesError('down', 'unavailable');
    await expect(
      app.get(EventInbox).receive('polis', request() as never),
    ).rejects.toThrow('down');
    expect(await db.getRepository(OutboxMessageEntity).count()).toBe(0);

    files.failNext = new OrganizationFilesError('too big', 'too-large');
    await app
      .get(EventInbox)
      .receive(
        'polis',
        request('0193a1b2-c3d4-7e5f-8a9b-200000000002') as never,
      );
    const [failed] = await db.getRepository(OutboxMessageEntity).find();
    expect(failed).toMatchObject({
      routingKey: 'tenant-export.failed',
      message: {
        payload: { exportId: EXPORT, service: 'test', reason: 'too-large' },
      },
    });
  });
});
