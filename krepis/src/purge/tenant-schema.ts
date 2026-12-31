import type { EntityManager } from 'typeorm';

import type { TenantPurgeOptions } from './tenant-purge.js';

// The event plumbing, and access changes: a deleted organization's tokens
// stay refused until the changes age out (`AccessChangesModule`).
export const ALWAYS_EXCLUDED = [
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

/**
 * The service's base tables with a tenant column (`organization_id`, or
 * `project_id` for a project, plus the options' own columns), and which of
 * them each has; what both the purge and the export start from.
 */
export async function tenantTables(
  manager: EntityManager,
  kind: 'organization' | 'project',
  options: Pick<
    TenantPurgeOptions,
    'exclude' | 'organizationColumns' | 'projectColumns' | 'tableColumns'
  >,
): Promise<Map<string, string[]>> {
  const columns =
    kind === 'organization'
      ? ['organization_id', ...(options.organizationColumns ?? [])]
      : ['project_id', ...(options.projectColumns ?? [])];
  const excluded = new Set([...ALWAYS_EXCLUDED, ...(options.exclude ?? [])]);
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
  for (const extra of options.tableColumns ?? []) {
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

/** The schema's foreign keys, from `pg_constraint`. */
export async function foreignKeys(
  manager: EntityManager,
): Promise<ForeignKey[]> {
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
