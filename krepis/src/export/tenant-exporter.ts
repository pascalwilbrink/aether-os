import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager, QueryRunner } from 'typeorm';

import { quote, tenantConditions } from '../purge/tenant-purger.js';
import { foreignKeys, tenantTables } from '../purge/tenant-schema.js';
import {
  SECRET_COLUMN,
  TENANT_EXPORT_OPTIONS,
  type ExportedTable,
  type TenantExportOptions,
} from './tenant-export.js';
import { ZipWriter } from './zip-writer.js';

/** A table an export reads: which rows (`$1` the organization) and columns. */
export interface ExportPlanTable {
  table: string;
  where: string;
  columns: string[];
  leftOut: string[];
}

/** Lines to add beside the tables, as `<name>.jsonl`. */
export interface ExportExtra {
  name: string;
  rows: Iterable<object> | AsyncIterable<object>;
}

/** A service's part, written to a temporary file the caller deletes (`discard`). */
export interface WrittenPart {
  path: string;
  sha256: string;
  sizeBytes: number;
  snapshotAt: string;
  tables: ExportedTable[];
  extras: { name: string; rows: number }[];
  discard(): Promise<void>;
}

const BATCH = 1000;
const encoder = new TextEncoder();

/**
 * Reads an organization's rows from every table the purge would delete
 * them from (docs/export.md), in one read-only `REPEATABLE READ`
 * snapshot, a thousand at a time in storage order, and writes them as JSON
 * Lines, one file per table, into a zip with a `manifest.json`. Columns
 * named like secrets and those the service names are left out.
 */
@Injectable()
export class TenantExporter {
  private readonly options: TenantExportOptions;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() @Inject(TENANT_EXPORT_OPTIONS) options?: TenantExportOptions,
  ) {
    this.options = options ?? {};
  }

  /** What an export reads: every table, its rows' condition, its columns. */
  async plan(manager: EntityManager = this.dataSource.manager) {
    const own = await tenantTables(manager, 'organization', this.options);
    const where = tenantConditions(own, [
      ...(await foreignKeys(manager)),
      ...(this.options.references ?? []).map((reference) => ({
        child: reference.child,
        childColumns: [...reference.childColumns],
        parent: reference.parent,
        parentColumns: [...reference.parentColumns],
        onDelete: 'a',
      })),
    ]);
    const rows: { table_name: string; column_name: string }[] =
      await manager.query(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = ANY($1)
          ORDER BY table_name, ordinal_position`,
        [[...where.keys()]],
      );
    const columnsOf = new Map<string, string[]>();
    for (const row of rows) {
      columnsOf.set(row.table_name, [
        ...(columnsOf.get(row.table_name) ?? []),
        row.column_name,
      ]);
    }
    const plan: ExportPlanTable[] = [];
    for (const table of [...where.keys()].sort()) {
      const excluded = (this.options.exportExclude ?? []).filter(
        (entry) => entry.table === table,
      );
      if (excluded.some((entry) => entry.columns === undefined)) continue;
      const named = new Set(excluded.flatMap((entry) => entry.columns ?? []));
      const included = new Set(
        (this.options.exportInclude ?? [])
          .filter((entry) => entry.table === table)
          .map((entry) => entry.column),
      );
      const all = columnsOf.get(table) ?? [];
      const leftOut = all.filter(
        (column) =>
          named.has(column) ||
          (SECRET_COLUMN.test(column) && !included.has(column)),
      );
      plan.push({
        table,
        where: where.get(table)!,
        columns: all.filter((column) => !leftOut.includes(column)),
        leftOut,
      });
    }
    return plan;
  }

  /** Writes the organization's part; `extras` after the tables. */
  async write(
    organizationId: string,
    manifest: Record<string, unknown>,
    extras: readonly ExportExtra[] = [],
  ): Promise<WrittenPart> {
    const dir = await mkdtemp(join(tmpdir(), 'aether-export-'));
    const path = join(dir, 'part.zip');
    const discard = () => rm(dir, { recursive: true, force: true });
    const zip = new ZipWriter(path);
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      await runner.startTransaction('REPEATABLE READ');
      await runner.query('SET TRANSACTION READ ONLY');
      await runner.query(`SET LOCAL TIME ZONE 'UTC'`);
      const [{ now }] = (await runner.query(
        `SELECT to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS now`,
      )) as { now: string }[];
      const plan = await this.plan(runner.manager);
      const tables: ExportedTable[] = [];
      for (const table of plan) {
        tables.push({
          table: table.table,
          columns: table.columns,
          leftOut: table.leftOut,
          rows: await this.writeTable(runner, zip, table, organizationId),
        });
      }
      const migration = await latestMigration(runner);
      await runner.commitTransaction();
      const written: { name: string; rows: number }[] = [];
      for (const extra of extras) {
        const entry = zip.entry(`${extra.name}.jsonl`);
        let count = 0;
        for await (const row of extra.rows) {
          await entry.push(encoder.encode(`${JSON.stringify(row)}\n`));
          count++;
        }
        await entry.end();
        written.push({ name: extra.name, rows: count });
      }
      const entry = zip.entry('manifest.json');
      await entry.push(
        encoder.encode(
          `${JSON.stringify(
            {
              format: 1,
              ...manifest,
              organizationId,
              snapshotAt: now,
              migration,
              tables,
              extras: written,
            },
            null,
            2,
          )}\n`,
        ),
      );
      await entry.end();
      const { sha256, sizeBytes } = await zip.finish();
      return {
        path,
        sha256,
        sizeBytes,
        snapshotAt: now,
        tables,
        extras: written,
        discard,
      };
    } catch (error) {
      zip.abort();
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await discard();
      throw error;
    } finally {
      await runner.release();
    }
  }

  private async writeTable(
    runner: QueryRunner,
    zip: ZipWriter,
    table: ExportPlanTable,
    organizationId: string,
  ): Promise<number> {
    const entry = zip.entry(`${table.table}.jsonl`);
    let after: string | null = null;
    let count = 0;
    for (;;) {
      const rows = (await runner.query(
        `SELECT t.ctid::text AS position, (to_jsonb(t) - $2::text[])::text AS line
           FROM ${quote(table.table)} t
          WHERE (${table.where}) AND ($3::tid IS NULL OR t.ctid > $3::tid)
          ORDER BY t.ctid
          LIMIT ${BATCH}`,
        [organizationId, table.leftOut, after],
      )) as { position: string; line: string }[];
      if (rows.length === 0) break;
      await entry.push(
        encoder.encode(rows.map((row) => `${row.line}\n`).join('')),
      );
      count += rows.length;
      after = rows[rows.length - 1].position;
      if (rows.length < BATCH) break;
    }
    await entry.end();
    return count;
  }
}

async function latestMigration(runner: QueryRunner): Promise<string | null> {
  const [exists] = (await runner.query(
    `SELECT to_regclass('migrations') IS NOT NULL AS present`,
  )) as { present: boolean }[];
  if (!exists?.present) return null;
  const [row] = (await runner.query(
    `SELECT name FROM migrations ORDER BY timestamp DESC, id DESC LIMIT 1`,
  )) as { name: string }[];
  return row?.name ?? null;
}
