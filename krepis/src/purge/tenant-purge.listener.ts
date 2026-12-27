import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import type { DomainEvent } from '../event/domain-event.js';
import { DomainEvents } from '../event/domain-events.js';
import { EVENTS_OPTIONS, type EventsOptions } from '../event/events.options.js';
import { OnDomainEvent } from '../event/on-domain-event.js';
import {
  TENANT_PURGE,
  TENANT_PURGE_COMPLETED,
  type TenantPurge,
  type TenantPurgeCompletedPayload,
} from './tenant-purge.js';
import { TenantPurger } from './tenant-purger.js';

/**
 * Purges a tenant when Polis deletes it, in the inbox's transaction: the
 * service's own `TENANT_PURGE` handlers first (secrets, stored objects),
 * then its rows, then `tenant-purge.completed` for Polis. A failure rolls
 * it all back and the event is delivered again.
 */
@Injectable()
export class TenantPurgeListener {
  private readonly logger = new Logger(TenantPurgeListener.name);

  constructor(
    private readonly purger: TenantPurger,
    private readonly events: DomainEvents,
    private readonly emitter: EventEmitter2,
    @Inject(EVENTS_OPTIONS) private readonly options: EventsOptions,
  ) {}

  @OnDomainEvent('polis.organization.deleted')
  async onOrganizationDeleted(
    event: DomainEvent<{ organizationId: string }>,
  ): Promise<void> {
    await this.purge({
      organizationId: event.payload.organizationId ?? event.organizationId,
      projectId: null,
    });
  }

  @OnDomainEvent('polis.project.deleted')
  async onProjectDeleted(
    event: DomainEvent<{ projectId: string; organizationId?: string }>,
  ): Promise<void> {
    await this.purge({
      organizationId: event.payload.organizationId ?? event.organizationId!,
      projectId: event.payload.projectId,
    });
  }

  /** Purges one tenant and reports it; also for tests. */
  async purge(tenant: TenantPurge): Promise<number> {
    await this.emitter.emitAsync(TENANT_PURGE, tenant);
    const deletedRows = await this.purger.purge(tenant);
    const payload: TenantPurgeCompletedPayload = {
      ...tenant,
      service: this.options.service,
      deletedRows,
    };
    await this.events.emit({
      eventType: TENANT_PURGE_COMPLETED,
      aggregateId: tenant.projectId ?? tenant.organizationId,
      aggregateVersion: 1,
      organizationId: tenant.organizationId,
      projectId: tenant.projectId,
      payload,
    });
    this.logger.log(
      `Purged ${tenant.projectId ? `project ${tenant.projectId}` : `organization ${tenant.organizationId}`}: ${deletedRows} rows`,
    );
    return deletedRows;
  }
}
