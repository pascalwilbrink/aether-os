import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';

import {
  TENANT_PURGE_OPTIONS,
  type TenantPurge,
  type TenantPurgeOptions,
} from './tenant-purge.js';

// The event plumbing, and access changes: a deleted organization's tokens
// stay refused until the changes age out (`AccessChangesModule`).
const ALWAYS_EXCLUDED = [
  'inbox',
  'outbox',
  'migrations',
  'typeorm_metadata',
  'access_changes',
];

/** A foreign key: `child(childColumns)` references `parent(parentColumns)`. */
export interface ForeignKey {
  child: string;
  childColumns: string[];
  parent: string;
  parentColumns: string[];
  /** Postgres's `confdeltype`: `c` cascade, `n` set null, `d` set default, `a` no action, `r` restrict. */
  onDelete: string;
}

/** A table to purge and its `WHERE`, in the order they're deleted. */
export interface PurgeStep {
  table: string;
  where: string;
}

/**
 * Deletes a tenant's rows from every table of the service's schema
 * (docs/deletion.md): the tables with a tenant column (`organization_id`,
 * or `project_id` for a project), and the rows that reference them through
 * foreign keys that don't cascade, children before parents. Run in the
 * caller's transaction, so a purge is whole or not at all, and running it
 * again finds nothing left.
 */
@Injectable()
export class TenantPurger {
  private readonly options: TenantPurgeOptions;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() @Inject(TENANT_PURGE_OPTIONS) options?: TenantPurgeOptions,
  ) {
    this.options = options ?? {};
  }

  /** Deletes the tenant's rows; how many. */
  async purge(tenant: TenantPurge): Promise<number> {
    // The transactional manager (typeorm-transactional), so the purge joins
    // the caller's transaction.
    const manager = this.dataSource.manager;
    const steps = purgeSteps(await this.tenantTables(manager, tenant), [
      ...(await foreignKeys(manager)),
      ...(this.options.references ?? []).map((reference) => ({
        child: reference.child,
        childColumns: [...reference.childColumns],
        parent: reference.parent,
        parentColumns: [...reference.parentColumns],
        onDelete: 'a',
      })),
    ]);
    const id = tenant.projectId ?? tenant.organizationId;
    let deleted = 0;
    for (const step of steps) {
      const result: unknown = await manager.query(
        `DELETE FROM "${step.table}" WHERE ${step.where}`,
        [id],
      );
      deleted += Array.isArray(result) ? Number(result[1] ?? 0) : 0;
    }
    return deleted;
  }

  /** The service's tables with a tenant column, and which of them each has. */
  private async tenantTables(
    manager: EntityManager,
    tenant: TenantPurge,
  ): Promise<Map<string, string[]>> {
    const columns =
      tenant.projectId === null
        ? ['organization_id', ...(this.options.organizationColumns ?? [])]
        : ['project_id', ...(this.options.projectColumns ?? [])];
    const excluded = new Set([
      ...ALWAYS_EXCLUDED,
      ...(this.options.exclude ?? []),
    ]);
    const rows: { table_name: string; column_name: string }[] =
      await manager.query(
        `SELECT c.table_name, c.column_name
           FROM information_schema.columns c
           JOIN information_schema.tables t
             ON t.table_schema = c.table_schema AND t.table_name = c.table_name
          WHERE c.table_schema = current_schema()
            AND t.table_type = 'BASE TABLE'
            AND c.column_name = ANY($1)
          ORDER BY c.table_name, c.column_name`,
        [columns],
      );
    const kind = tenant.projectId === null ? 'organization' : 'project';
    for (const extra of this.options.tableColumns ?? []) {
      if (extra.tenant === kind) {
        rows.push({ table_name: extra.table, column_name: extra.column });
      }
    }
    const tables = new Map<string, string[]>();
    for (const row of rows) {
      if (excluded.has(row.table_name)) continue;
      tables.set(row.table_name, [
        ...(tables.get(row.table_name) ?? []),
        row.column_name,
      ]);
    }
    return tables;
  }
}

async function foreignKeys(manager: EntityManager): Promise<ForeignKey[]> {
  const rows: {
    child: string;
    child_columns: string[];
    parent: string;
    parent_columns: string[];
    on_delete: string;
  }[] = await manager.query(
    `SELECT child.relname AS child,
            ARRAY(SELECT a.attname FROM unnest(con.conkey) WITH ORDINALITY k(n, i)
                    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n
                   ORDER BY k.i)::text[] AS child_columns,
            parent.relname AS parent,
            ARRAY(SELECT a.attname FROM unnest(con.confkey) WITH ORDINALITY k(n, i)
                    JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n
                   ORDER BY k.i)::text[] AS parent_columns,
            con.confdeltype::text AS on_delete
       FROM pg_constraint con
       JOIN pg_class child ON child.oid = con.conrelid
       JOIN pg_class parent ON parent.oid = con.confrelid
       JOIN pg_namespace ns ON ns.oid = child.relnamespace
      WHERE con.contype = 'f' AND ns.nspname = current_schema()`,
  );
  return rows.map((row) => ({
    child: row.child,
    childColumns: row.child_columns,
    parent: row.parent,
    parentColumns: row.parent_columns,
    onDelete: row.on_delete,
  }));
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

/**
 * The deletes, children before parents. A table with a tenant column is
 * deleted by it (`$1` is the tenant's ID); a table that only references one
 * through a foreign key that doesn't cascade is deleted by that reference,
 * so the parent's delete isn't refused. Cascading keys are left to
 * Postgres. A table referencing itself is one statement, which Postgres
 * checks as a whole.
 */
export function purgeSteps(
  tenantTables: ReadonlyMap<string, readonly string[]>,
  keys: readonly ForeignKey[],
): PurgeStep[] {
  const blocking = keys.filter(
    (key) => key.onDelete !== 'c' && key.child !== key.parent,
  );
  // Every table reached from a tenant's table through such keys.
  const reached = new Set(tenantTables.keys());
  for (let changed = true; changed;) {
    changed = false;
    for (const key of blocking) {
      if (reached.has(key.parent) && !reached.has(key.child)) {
        reached.add(key.child);
        changed = true;
      }
    }
  }
  const where = new Map<string, string>();
  const condition = (table: string, path: ReadonlySet<string>): string => {
    const known = where.get(table);
    if (known !== undefined) return known;
    const own = tenantTables.get(table);
    if (own) {
      const text = own.map((column) => `${quote(column)} = $1`).join(' OR ');
      where.set(table, text);
      return text;
    }
    const inner = new Set([...path, table]);
    const references = blocking
      .filter((k) => k.child === table && reached.has(k.parent))
      // A cycle of references ends where it started.
      .filter((k) => !inner.has(k.parent))
      .map(
        (k) =>
          `(${k.childColumns.map(quote).join(', ')}) IN (SELECT ${k.parentColumns
            .map(quote)
            .join(
              ', ',
            )} FROM ${quote(k.parent)} WHERE ${condition(k.parent, inner)})`,
      );
    const text = references.length ? references.join(' OR ') : 'FALSE';
    where.set(table, text);
    return text;
  };
  for (const table of reached) condition(table, new Set());

  const steps: PurgeStep[] = [];
  const done = new Set<string>();
  const visiting = new Set<string>();
  const visit = (table: string) => {
    if (done.has(table) || visiting.has(table)) return;
    visiting.add(table);
    for (const key of blocking) {
      if (key.parent === table && where.has(key.child)) visit(key.child);
    }
    visiting.delete(table);
    done.add(table);
    steps.push({ table, where: where.get(table)! });
  };
  for (const table of [...where.keys()].sort()) visit(table);
  return steps;
}
