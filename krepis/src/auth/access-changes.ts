import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import type { DomainEvent } from '../event/domain-event.js';
import { OnDomainEvent } from '../event/on-domain-event.js';
import { AccessChangeEntity } from './access-change.entity.js';
import type { Principal } from './principal.js';

/**
 * Polis's events that take access away or change it (docs/events.md):
 * merge them into a service's `subscribe.polis` (Polis itself gets them as
 * its own local events). Grants don't count: a token without a new role
 * misses nothing it should not have.
 */
export const ACCESS_CHANGE_EVENTS = [
  'membership.role-changed',
  'membership.revoked',
  'project-membership.role-changed',
  'project-membership.revoked',
] as const;

/** The problem code of a token refused for being older than a change to its principal's access. */
export const ACCESS_CHANGED = 'ACCESS_CHANGED';

export const ACCESS_CHANGES_OPTIONS = Symbol('ACCESS_CHANGES_OPTIONS');

export interface AccessChangesOptions {
  /**
   * How long a change is remembered: longer than any access token lives
   * (Pistis's `ACCESS_TOKEN_TTL_SECONDS`, at most 15 minutes). A day.
   */
  retentionMs?: number;
  /**
   * How often the changes other instances of the service recorded are read
   * (5 seconds); 0 disables the timer (tests call `refresh`).
   */
  refreshIntervalMs?: number;
}

/** What Krepis reads of the four events' payloads. */
interface AccessChangePayload {
  principal: { sub: string };
  scope: { organizationId: string };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Refusing a principal's tokens issued before Polis revoked or changed its
 * access (docs/identity.md, Revocation): a token lives up to 15 minutes, and
 * its roles are what they were when Pistis issued it. Each change is kept in
 * the service's `access_changes` table (in the inbox's transaction, so every
 * instance of the service sees it) and in memory, read again every few
 * seconds; `AuthGuard` asks `isStale` on every request, without a query.
 *
 * Until the table was first read (the database down at start) nothing is
 * refused: tokens are still verified and expire as before.
 */
@Injectable()
export class AccessChanges implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AccessChanges.name);
  private readonly retentionMs: number;
  private readonly refreshIntervalMs: number;
  /** `<organizationId>:<sub>` → when its access last changed (ms). */
  private changes = new Map<string, number>();
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<unknown> | undefined;

  constructor(
    @Inject(ACCESS_CHANGES_OPTIONS) options: AccessChangesOptions,
    @InjectRepository(AccessChangeEntity)
    private readonly repository: Repository<AccessChangeEntity>,
  ) {
    this.retentionMs = options.retentionMs ?? DAY_MS;
    this.refreshIntervalMs = options.refreshIntervalMs ?? 5000;
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.tick();
    if (this.refreshIntervalMs > 0) {
      this.timer = setInterval(() => void this.tick(), this.refreshIntervalMs);
      this.timer.unref();
    }
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /**
   * Whether the principal's token was issued before its access in the
   * token's organization last changed. Tokens issued in the second of the
   * change pass (`iat` is in whole seconds), as do platform service tokens,
   * which have no organization.
   */
  isStale(principal: Principal): boolean {
    if (
      principal.organizationId === null ||
      principal.subType === 'service' ||
      principal.issuedAt === undefined
    ) {
      return false;
    }
    const changedAt = this.changes.get(
      key(principal.organizationId, principal.sub),
    );
    return (
      changedAt !== undefined &&
      principal.issuedAt < Math.floor(changedAt / 1000)
    );
  }

  @OnDomainEvent('polis.membership.role-changed')
  async onMembershipRoleChanged(event: DomainEvent): Promise<void> {
    await this.record(event);
  }

  @OnDomainEvent('polis.membership.revoked')
  async onMembershipRevoked(event: DomainEvent): Promise<void> {
    await this.record(event);
  }

  @OnDomainEvent('polis.project-membership.role-changed')
  async onProjectMembershipRoleChanged(event: DomainEvent): Promise<void> {
    await this.record(event);
  }

  @OnDomainEvent('polis.project-membership.revoked')
  async onProjectMembershipRevoked(event: DomainEvent): Promise<void> {
    await this.record(event);
  }

  /**
   * Keeps the change, in the handler's transaction (the inbox's, or Polis's
   * own), never moving a principal's time back for an older event.
   */
  async record(event: DomainEvent): Promise<void> {
    const payload = event.payload as AccessChangePayload;
    const organizationId =
      payload.scope?.organizationId ?? event.organizationId;
    const sub = payload.principal?.sub;
    if (!organizationId || !sub) {
      this.logger.warn(
        `${event.eventType} ${event.eventId} names no principal or organization`,
      );
      return;
    }
    // Consumed events carry the time as a string (JSON).
    const changedAt = new Date(event.occurredAt);
    await this.repository.query(
      `INSERT INTO access_changes (organization_id, sub, changed_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, sub) DO UPDATE
       SET changed_at = GREATEST(access_changes.changed_at, EXCLUDED.changed_at)`,
      [organizationId, sub, changedAt],
    );
    // At once for this instance; the others read it within a refresh. Should
    // the transaction roll back, the event is delivered again.
    this.remember(organizationId, sub, changedAt.getTime());
  }

  /**
   * Reads the changes within the retention period, and deletes older ones.
   * Kept in memory are the later of what's read and what's known.
   */
  async refresh(now = new Date()): Promise<void> {
    const since = new Date(now.getTime() - this.retentionMs);
    await this.repository.query(
      `DELETE FROM access_changes WHERE changed_at < $1`,
      [since],
    );
    const rows: {
      organization_id: string;
      sub: string;
      changed_at: Date;
    }[] = await this.repository.query(
      `SELECT organization_id, sub, changed_at FROM access_changes`,
    );
    const previous = this.changes;
    this.changes = new Map();
    for (const row of rows) {
      this.remember(row.organization_id, row.sub, row.changed_at.getTime());
    }
    for (const [name, changedAt] of previous) {
      if (changedAt >= since.getTime()) {
        this.changes.set(
          name,
          Math.max(changedAt, this.changes.get(name) ?? changedAt),
        );
      }
    }
  }

  private remember(organizationId: string, sub: string, changedAt: number) {
    const name = key(organizationId, sub);
    this.changes.set(name, Math.max(changedAt, this.changes.get(name) ?? 0));
  }

  private tick(): Promise<unknown> {
    if (!this.running) {
      this.running = this.refresh()
        .catch((error: unknown) =>
          this.logger.warn(
            `Reading access changes failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
        .finally(() => {
          this.running = undefined;
        });
    }
    return this.running;
  }
}

function key(organizationId: string, sub: string): string {
  return `${organizationId}:${sub}`;
}

/**
 * Refuses tokens issued before Polis revoked or changed the principal's
 * access (`AccessChanges`; `AuthGuard` checks it when it's there). Import
 * once in the app module, next to `AuthModule`; the service subscribes to
 * `ACCESS_CHANGE_EVENTS` from Polis and has the `access_changes` table.
 */
@Global()
@Module({})
export class AccessChangesModule {
  static forRoot(options: AccessChangesOptions = {}): DynamicModule {
    return {
      module: AccessChangesModule,
      global: true,
      imports: [TypeOrmModule.forFeature([AccessChangeEntity])],
      providers: [
        { provide: ACCESS_CHANGES_OPTIONS, useValue: options },
        AccessChanges,
      ],
      exports: [AccessChanges],
    };
  }
}
