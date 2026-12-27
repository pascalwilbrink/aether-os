import { Injectable, Logger } from '@nestjs/common';

import {
  EVENT_RECEIVED,
  OnDomainEvent,
  TENANT_PURGE_COMPLETED,
  type ReceivedEvent,
} from '@mnemon/core';

import { isAuditedService } from './audit-services.js';
import { AuditService } from './audit.service.js';

/**
 * Records every event consumed (Krepis's `EVENT_RECEIVED`, in the inbox's
 * transaction, so a failure retries the message): an organization's
 * events, from the audited services. Not what follows an organization's
 * deletion (docs/deletion.md): Polis's `organization.deleted`, after which
 * Mnemon has purged the organization's entries (Krepis's
 * `TenantPurgeModule`, before this handler), and every service's
 * `tenant-purge.completed`, which would start its log again.
 */
@Injectable()
export class AuditRecorder {
  private readonly logger = new Logger(AuditRecorder.name);

  constructor(private readonly audit: AuditService) {}

  @OnDomainEvent(EVENT_RECEIVED)
  async onEvent({ source, event }: ReceivedEvent): Promise<void> {
    if (!isAuditedService(source)) {
      this.logger.warn(`An event from ${source} isn't audited`);
      return;
    }
    if (
      event.eventType === TENANT_PURGE_COMPLETED ||
      (source === 'polis' && event.eventType === 'organization.deleted')
    ) {
      return;
    }
    await this.audit.record(source, event);
  }
}
