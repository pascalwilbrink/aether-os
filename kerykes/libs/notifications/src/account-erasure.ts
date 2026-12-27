import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  OnDomainEvent,
  type DomainEvent,
  type PistisEvents,
} from '@kerykes/core';

import {
  NotificationEntity,
  NotificationPreferenceEntity,
} from './notification.entities.js';

/**
 * An erased account (Pistis's `user.deleted`, docs/deletion.md): what was
 * sent to them goes, in every organization: their notifications with their
 * email deliveries, and their preferences. Their membership copy goes with
 * Polis's `membership.revoked`; invitation emails were the organization's
 * and to an address, not to them.
 */
@Injectable()
export class AccountErasure {
  constructor(
    @InjectRepository(NotificationEntity)
    private readonly notifications: Repository<NotificationEntity>,
    @InjectRepository(NotificationPreferenceEntity)
    private readonly preferences: Repository<NotificationPreferenceEntity>,
  ) {}

  @OnDomainEvent('pistis.user.deleted')
  async onUserDeleted(
    event: DomainEvent<PistisEvents.PistisEventPayloads['user.deleted']>,
  ): Promise<void> {
    const { userId } = event.payload;
    await this.notifications.query(
      `DELETE FROM email_deliveries WHERE notification_id IN (SELECT id FROM notifications WHERE recipient = $1)`,
      [userId],
    );
    await this.notifications.delete({ recipient: userId });
    await this.preferences.delete({ userId });
  }
}
