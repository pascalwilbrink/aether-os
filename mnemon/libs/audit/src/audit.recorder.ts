import { Injectable, Logger } from '@nestjs/common';

import {
  EVENT_RECEIVED,
  OnDomainEvent,
  type ReceivedEvent,
} from '@mnemon/core';

import { isAuditedService } from './audit-services.js';
import { AuditService } from './audit.service.js';

/**
 * Records every event consumed (Krepis's `EVENT_RECEIVED`, in the inbox's
 * transaction, so a failure retries the message): an organization's
 * events, from the audited services.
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
    await this.audit.record(source, event);
  }
}
