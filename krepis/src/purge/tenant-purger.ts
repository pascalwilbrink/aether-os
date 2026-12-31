import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import { foreignKeys, tenantTables, type ForeignKey } from './tenant-schema.js';
import {
  TENANT_PURGE_OPTIONS,
  type TenantPurge,
  type TenantPurgeOptions,
} from './tenant-purge.js';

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
    const steps = purgeSteps(
      await tenantTables(
        manager,
        tenant.projectId === null ? 'organization' : 'project',
        this.options,
      ),
      [
        ...(await foreignKeys(manager)),
        ...(this.options.references ?? []).map((reference) => ({
          child: reference.child,
          childColumns: [...reference.childColumns],
          parent: reference.parent,
          parentColumns: [...reference.parentColumns],
          onDelete: 'a',
        })),
      ],
    );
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
}

export const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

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
  const where = tenantConditions(tenantTables, blocking);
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

/**
 * Every table reached from a tenant's table through the given foreign keys
 * (a table referencing itself aside), and the `WHERE` that picks the
 * tenant's rows in it (`$1` the tenant's ID): its own tenant column, or the
 * references to a reached parent's rows. The purge passes the keys that
 * don't cascade; the export every key.
 */
export function tenantConditions(
  tenantTables: ReadonlyMap<string, readonly string[]>,
  keys: readonly ForeignKey[],
): Map<string, string> {
  const blocking = keys.filter((key) => key.child !== key.parent);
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
  return where;
}

export type { ForeignKey } from './tenant-schema.js';
