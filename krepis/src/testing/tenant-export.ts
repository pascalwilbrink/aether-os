import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { INestApplicationContext } from '@nestjs/common';
import { unzipSync } from 'fflate';
import { DataSource } from 'typeorm';

import type { DomainEvent } from '../event/domain-event.js';
import { EventInbox } from '../event/event-inbox.js';
import {
  OrganizationFiles,
  type OrganizationFileToUpload,
} from '../export/organization-files.js';
import {
  SECRET_COLUMN,
  TENANT_EXPORT_OPTIONS,
  type TenantExportCompletedPayload,
  type TenantExportFailedPayload,
  type TenantExportOptions,
} from '../export/tenant-export.js';
import { TenantExporter } from '../export/tenant-exporter.js';

/**
 * Loculus's organization files in memory, for a service's e2e tests:
 * `.overrideProvider(OrganizationFiles).useValue(new CapturedOrganizationFiles())`.
 */
export class CapturedOrganizationFiles extends OrganizationFiles {
  readonly configured = true;
  readonly kept = new Map<
    string,
    { organizationId: string; file: OrganizationFileToUpload; bytes: Buffer }
  >();
  readonly removed: string[] = [];

  async upload(
    organizationId: string,
    file: OrganizationFileToUpload,
  ): Promise<string> {
    const id = randomUUID();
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

  remove(_organizationId: string, fileId: string): Promise<void> {
    this.removed.push(fileId);
    this.kept.delete(fileId);
    return Promise.resolve();
  }
}

/** A service's part of an export, as a test reads it back. */
export interface ExportedPartForTest {
  payload: TenantExportCompletedPayload;
  manifest: Record<string, unknown>;
  /** Each table's (and extra's) lines, by name. */
  tables: Record<string, Record<string, unknown>[]>;
  /**
   * `table.column` for every column of a line named like a secret that the
   * service doesn't keep on purpose (`exportInclude`): empty, always.
   */
  secretColumns: string[];
  /** The part's zips of file bytes (`addFiles`): each one's entries and manifest. */
  fileParts: {
    fileName: string;
    manifest: Record<string, unknown>;
    entries: Record<string, Uint8Array>;
  }[];
}

/**
 * Asks the app for its part of an export of the organization, as Polis's
 * `organization-export.requested` would (through the inbox), and reads
 * the part back (`CapturedOrganizationFiles`, or downloaded) (docs/export.md).
 * Fails when the service answered `tenant-export.failed`, or when a line
 * carries a column the plan doesn't export.
 */
export async function exportOrganizationPart(
  app: INestApplicationContext,
  organizationId: string,
): Promise<ExportedPartForTest> {
  const files = app.get(OrganizationFiles);
  const exportId = randomUUID();
  await app.get(EventInbox).receive('polis', {
    eventId: randomUUID(),
    eventType: 'organization-export.requested',
    schemaVersion: 1,
    occurredAt: new Date(),
    organizationId,
    projectId: null,
    aggregateId: exportId,
    aggregateVersion: 1,
    actor: null,
    payload: { exportId, organizationId, requestedBy: 'owner' },
  } as DomainEvent);
  const rows: { message: DomainEvent }[] = await app
    .get(DataSource)
    .query(
      `SELECT message FROM outbox WHERE message->>'aggregateId' = $1 AND message->>'eventType' LIKE 'tenant-export.%'`,
      [exportId],
    );
  const answer = rows[0]?.message;
  if (!answer) throw new Error('The service published no tenant-export event');
  if (answer.eventType !== 'tenant-export.completed') {
    throw new Error(
      `The export failed: ${(answer.payload as TenantExportFailedPayload).reason}`,
    );
  }
  const payload = answer.payload as TenantExportCompletedPayload;
  const zip = unzipSync(
    new Uint8Array(await partBytes(files, organizationId, payload.fileId)),
  );
  const decoder = new TextDecoder();
  const plan = await app.get(TenantExporter).plan();
  const columns = new Map(plan.map((table) => [table.table, table.columns]));
  const tables: Record<string, Record<string, unknown>[]> = {};
  const included = new Set(
    (optionsOf(app).exportInclude ?? []).map(
      ({ table, column }) => `${table}.${column}`,
    ),
  );
  const secretColumns = new Set<string>();
  for (const [name, bytes] of Object.entries(zip)) {
    if (!name.endsWith('.jsonl')) continue;
    const table = name.slice(0, -'.jsonl'.length);
    const lines = decoder
      .decode(bytes)
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const allowed = columns.get(table);
    for (const line of allowed ? lines : []) {
      const extra = Object.keys(line).filter((key) => !allowed!.includes(key));
      if (extra.length > 0) {
        throw new Error(`${table} exported ${extra.join(', ')}`);
      }
    }
    for (const line of lines) {
      for (const key of Object.keys(line)) {
        const name = `${table}.${key}`;
        if (SECRET_COLUMN.test(key) && !included.has(name)) {
          secretColumns.add(name);
        }
      }
    }
    tables[table] = lines;
  }
  const fileParts: ExportedPartForTest['fileParts'] = [];
  for (const file of payload.files ?? []) {
    const entries = unzipSync(
      new Uint8Array(await partBytes(files, organizationId, file.fileId)),
    );
    fileParts.push({
      fileName: file.fileName,
      manifest: JSON.parse(decoder.decode(entries['manifest.json'])) as Record<
        string,
        unknown
      >,
      entries,
    });
  }
  return {
    payload,
    fileParts,
    manifest: JSON.parse(decoder.decode(zip['manifest.json'])) as Record<
      string,
      unknown
    >,
    tables,
    secretColumns: [...secretColumns],
  };
}

function optionsOf(app: INestApplicationContext): TenantExportOptions {
  try {
    return app.get<TenantExportOptions>(TENANT_EXPORT_OPTIONS);
  } catch {
    return {};
  }
}

/** The part's bytes: kept in memory, or downloaded where files are real (Loculus's own). */
async function partBytes(
  files: OrganizationFiles,
  organizationId: string,
  fileId: string,
): Promise<ArrayBuffer | Buffer> {
  if (files instanceof CapturedOrganizationFiles) {
    const kept = files.kept.get(fileId);
    if (!kept) throw new Error(`No file ${fileId} was kept`);
    return kept.bytes;
  }
  const { url } = await files.download(organizationId, fileId);
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`Downloading the part: ${answer.status}`);
  return answer.arrayBuffer();
}

/**
 * The schema test (docs/export.md, Security): every table and column the
 * service exports and those it leaves out, as text for a snapshot file
 * (`toMatchFileSnapshot('./export-columns.snap')`), so a new one shows in
 * the pull request that adds it. Throws when a column kept against the
 * name rule (`exportInclude`) or named in `exportExclude` isn't in the
 * schema, so the lists can't go stale.
 */
export async function exportColumnsSnapshot(
  app: INestApplicationContext,
): Promise<string> {
  const plan = await app.get(TenantExporter).plan();
  const options = optionsOf(app);
  const schema: { table_name: string; column_name: string }[] = await app
    .get(DataSource)
    .query(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()`,
    );
  const has = (table: string, column?: string) =>
    schema.some(
      (row) =>
        row.table_name === table &&
        (column === undefined || row.column_name === column),
    );
  for (const { table, column } of options.exportInclude ?? []) {
    if (!has(table, column)) {
      throw new Error(
        `exportInclude names ${table}.${column}, which isn't there`,
      );
    }
    if (!SECRET_COLUMN.test(column)) {
      throw new Error(
        `exportInclude names ${table}.${column}, which the rule keeps anyway`,
      );
    }
  }
  for (const { table, columns } of options.exportExclude ?? []) {
    for (const column of columns ?? [undefined]) {
      if (!has(table, column)) {
        throw new Error(
          `exportExclude names ${table}${column ? `.${column}` : ''}, which isn't there`,
        );
      }
    }
  }
  const snapshot = Object.fromEntries(
    plan.map((table) => [
      table.table,
      table.leftOut.length > 0
        ? { columns: table.columns, leftOut: table.leftOut }
        : { columns: table.columns },
    ]),
  );
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

/**
 * Inserts one row into `table` for an export's test: `values` as given,
 * every other column without a default and not nullable filled with a
 * value of its type (the first value its check constraint names, when it
 * has one); returns the row's `id` (its `organization_id` in a table keyed
 * by the organization). For a table that references no other,
 * such as a service's main table.
 */
export async function seedRow(
  app: INestApplicationContext,
  table: string,
  values: Record<string, unknown>,
): Promise<string> {
  const dataSource = app.get(DataSource);
  const columns: {
    column_name: string;
    data_type: string;
    is_nullable: string;
    column_default: string | null;
    is_generated: string;
  }[] = await dataSource.query(
    `SELECT column_name, data_type, is_nullable, column_default, is_generated
       FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = $1`,
    [table],
  );
  if (columns.length === 0) throw new Error(`No table ${table}`);
  const checks: { column_name: string; definition: string }[] =
    await dataSource.query(
      `SELECT a.attname AS column_name, pg_get_constraintdef(c.oid) AS definition
         FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.contype = 'c' AND c.conrelid = $1::regclass
          AND array_length(c.conkey, 1) = 1`,
      [table],
    );
  const row: Record<string, unknown> = { ...values };
  for (const column of columns) {
    const name = column.column_name;
    if (name in row) continue;
    if (
      column.is_nullable === 'YES' ||
      column.column_default !== null ||
      column.is_generated === 'ALWAYS'
    ) {
      continue;
    }
    const check = checks.find((entry) => entry.column_name === name);
    const allowed = /'([^']*)'/.exec(check?.definition ?? '')?.[1];
    row[name] = allowed ?? sampleValue(column.data_type, name);
  }
  const hasId = columns.some((column) => column.column_name === 'id');
  if (hasId) row.id ??= randomUUID();
  const names = Object.keys(row);
  await dataSource.query(
    `INSERT INTO "${table}" (${names.map((name) => `"${name}"`).join(', ')})
     VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
    names.map((name) => {
      const value = row[name];
      return value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        !(value instanceof Date) &&
        !Buffer.isBuffer(value)
        ? JSON.stringify(value)
        : value;
    }),
  );
  return (hasId ? row.id : row.organization_id) as string;
}

function sampleValue(dataType: string, name: string): unknown {
  switch (dataType) {
    case 'uuid':
      return randomUUID();
    case 'integer':
    case 'bigint':
    case 'smallint':
    case 'numeric':
    case 'double precision':
    case 'real':
      return name === 'version' ? 1 : 0;
    case 'boolean':
      return false;
    case 'timestamp with time zone':
    case 'timestamp without time zone':
    case 'date':
      return new Date();
    case 'jsonb':
    case 'json':
      return {};
    case 'ARRAY':
      return [];
    case 'bytea':
      return Buffer.from('');
    default:
      return `seeded-${name}-${randomUUID().slice(0, 8)}`;
  }
}
