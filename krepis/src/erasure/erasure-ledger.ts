import { z } from 'zod';

import type { DomainEvent } from '../event/domain-event.js';
import { putObject, type S3BucketOptions } from './s3-put.js';

/**
 * The erasure ledger (`../docs/backups.md`, Deletions): every erasure a
 * service publishes (Pistis's `user.deleted`, Polis's organizations and
 * projects), written as one object outside the databases, in the backup
 * bucket's `erasures/`, so a restore re-applies them without reading the
 * databases it is restoring.
 */
export interface ErasureEntry {
  eventId: string;
  service: string;
  eventType: string;
  occurredAt: string;
  aggregateId: string;
  organizationId: string | null;
  projectId: string | null;
  /** The event's payload: IDs only, as every erasure event's is. */
  payload: unknown;
}

/** Writes erasures to the ledger; a failure throws (the erasure rolls back). */
export abstract class ErasureLedger {
  abstract readonly enabled: boolean;
  abstract record(entry: ErasureEntry): Promise<void>;
}

/** No ledger configured (local development, a deployment without backups). */
export class NoErasureLedger extends ErasureLedger {
  readonly enabled = false;
  async record(): Promise<void> {}
}

/**
 * One object per erasure, `<prefix>erasures/<time>-<service>-<event>-<id>.json`:
 * named by time, so `rclone lsf` lists them in order and a restore takes
 * those after its moment. Written again with the same name and body if the
 * transaction is retried.
 */
export class S3ErasureLedger extends ErasureLedger {
  readonly enabled = true;

  constructor(private readonly options: S3BucketOptions & { prefix: string }) {
    super();
  }

  async record(entry: ErasureEntry): Promise<void> {
    await putObject(
      this.options,
      erasureKey(this.options.prefix, entry),
      `${JSON.stringify(entry)}\n`,
    );
  }
}

export function erasureKey(prefix: string, entry: ErasureEntry): string {
  // 2026-12-29T10:15:00.123Z → 20261229T101500.123Z: sorts as time does.
  const time = new Date(entry.occurredAt).toISOString().replace(/[-:]/g, '');
  return `${prefix}erasures/${time}-${entry.service}-${entry.eventType}-${entry.eventId}.json`;
}

export function erasureEntry(
  service: string,
  event: DomainEvent<unknown>,
): ErasureEntry {
  return {
    eventId: event.eventId,
    service,
    eventType: event.eventType,
    occurredAt: new Date(event.occurredAt).toISOString(),
    aggregateId: event.aggregateId,
    organizationId: event.organizationId ?? null,
    projectId: event.projectId ?? null,
    payload: event.payload,
  };
}

/**
 * The ledger's variables, for a service's env schema
 * (`...zErasureLedgerEnv.shape`). Faber sets them with backups
 * (`aether:backup`); without `ERASURE_LEDGER_BUCKET` there's no ledger.
 */
export const zErasureLedgerEnv = z.object({
  ERASURE_LEDGER_ENDPOINT: z.url().optional(),
  ERASURE_LEDGER_BUCKET: z.string().min(1).optional(),
  /** Before `erasures/`, ending in `/` (the backups' own prefix). */
  ERASURE_LEDGER_PREFIX: z.string().default(''),
  ERASURE_LEDGER_REGION: z.string().min(1).default('us-east-1'),
  ERASURE_LEDGER_ACCESS_KEY_ID: z.string().min(1).optional(),
  ERASURE_LEDGER_SECRET_ACCESS_KEY: z.string().min(1).optional(),
});

export type ErasureLedgerEnv = z.infer<typeof zErasureLedgerEnv>;

/** The ledger the variables describe: none without a bucket, else all of them. */
export function erasureLedgerFromEnv(env: ErasureLedgerEnv): ErasureLedger {
  if (!env.ERASURE_LEDGER_BUCKET) {
    return new NoErasureLedger();
  }
  const missing = (
    [
      'ERASURE_LEDGER_ENDPOINT',
      'ERASURE_LEDGER_ACCESS_KEY_ID',
      'ERASURE_LEDGER_SECRET_ACCESS_KEY',
    ] as const
  ).filter((name) => !env[name]);
  if (missing.length) {
    throw new Error(
      `ERASURE_LEDGER_BUCKET is set, so the erasure ledger needs ${missing.join(', ')}`,
    );
  }
  return new S3ErasureLedger({
    endpoint: env.ERASURE_LEDGER_ENDPOINT!,
    bucket: env.ERASURE_LEDGER_BUCKET,
    region: env.ERASURE_LEDGER_REGION,
    accessKeyId: env.ERASURE_LEDGER_ACCESS_KEY_ID!,
    secretAccessKey: env.ERASURE_LEDGER_SECRET_ACCESS_KEY!,
    prefix: env.ERASURE_LEDGER_PREFIX,
  });
}
