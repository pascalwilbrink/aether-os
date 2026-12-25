import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, type Repository } from 'typeorm';

import { Directory } from '@kerykes/directory';

import { digestEmailFor } from './email-content.js';
import { EmailSender } from './email-sender.js';
import {
  EmailDeliveryEntity,
  type EmailDeliveryStatus,
  type NotificationEntity,
} from './notification.entities.js';
import {
  NOTIFICATIONS_OPTIONS,
  type NotificationsOptions,
} from './notifications.options.js';
import { NotificationsService } from './notifications.service.js';

const LEASE_MS = 5 * 60_000;
const BATCH = 500;

/**
 * Sends daily digests (docs/notifications.md, Preferences): the emails a
 * recipient chose to get as a digest wait, `digest`, until their digest
 * hour; each round (`EmailDispatcher.tick`) claims the due ones like single
 * emails (a lease, `FOR UPDATE SKIP LOCKED`), gathers them per organization
 * and recipient, leaves out those the recipient may no longer see, and
 * sends one email for the rest. A failed try is retried like a single
 * email's, every one of the digest's deliveries together.
 */
@Injectable()
export class DigestSender {
  private readonly logger = new Logger(DigestSender.name);

  constructor(
    @InjectRepository(EmailDeliveryEntity)
    private readonly deliveries: Repository<EmailDeliveryEntity>,
    private readonly notifications: NotificationsService,
    private readonly directory: Directory,
    private readonly sender: EmailSender,
    @Inject(NOTIFICATIONS_OPTIONS)
    private readonly options: NotificationsOptions,
  ) {}

  /** One round: the digests due; how many deliveries were handled. */
  async tick(now = new Date()): Promise<number> {
    const claimed = await this.claim(now);
    if (claimed.length === 0) return 0;
    const notifications = new Map(
      (
        await this.notifications.findMany(
          claimed.map((delivery) => delivery.notificationId),
        )
      ).map((notification) => [notification.id, notification]),
    );
    const groups = new Map<
      string,
      { delivery: EmailDeliveryEntity; notification: NotificationEntity }[]
    >();
    const gone: EmailDeliveryEntity[] = [];
    for (const delivery of claimed) {
      const notification = notifications.get(delivery.notificationId);
      if (!notification) {
        gone.push(delivery);
        continue;
      }
      const key = `${notification.organizationId}:${notification.recipient}`;
      groups.set(key, [...(groups.get(key) ?? []), { delivery, notification }]);
    }
    await this.finish(gone, 'skipped', 'the notification is gone');
    for (const group of groups.values()) {
      await this.send(group, now);
    }
    return claimed.length;
  }

  private claim(now: Date): Promise<EmailDeliveryEntity[]> {
    return this.deliveries.manager.transaction(async (manager) => {
      const repository = manager.getRepository(EmailDeliveryEntity);
      const due = await repository.find({
        where: {
          status: 'pending',
          digest: true,
          nextAttemptAt: LessThanOrEqual(now),
        },
        order: { nextAttemptAt: 'ASC' },
        take: BATCH,
        lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
      });
      if (due.length > 0) {
        await repository.update(
          due.map((delivery) => delivery.notificationId),
          { nextAttemptAt: new Date(now.getTime() + LEASE_MS) },
        );
      }
      return due;
    });
  }

  private async send(
    group: {
      delivery: EmailDeliveryEntity;
      notification: NotificationEntity;
    }[],
    now: Date,
  ): Promise<void> {
    const { organizationId, recipient } = group[0].notification;
    const deliveries = group.map(({ delivery }) => delivery);
    try {
      const allowed: typeof group = [];
      const refused: EmailDeliveryEntity[] = [];
      for (const entry of group) {
        if (await this.notifications.mayReceive(entry.notification)) {
          allowed.push(entry);
        } else {
          refused.push(entry.delivery);
        }
      }
      await this.finish(refused, 'skipped', 'no longer has access');
      if (allowed.length === 0) return;
      const sending = allowed.map(({ delivery }) => delivery);
      const user = await this.directory.user(recipient);
      if (!user || user.status !== 'active') {
        return this.finish(sending, 'skipped', 'not an active user');
      }
      if (!user.email) {
        return this.finish(sending, 'skipped', 'no email address');
      }
      const ordered = allowed
        .map(({ notification }) => notification)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      await this.sender.send(
        digestEmailFor(
          organizationId,
          await this.directory.organizationName(organizationId),
          ordered,
          user.email,
          this.options.irisUrl,
        ),
      );
      await this.deliveries.update(
        { notificationId: In(sending.map((d) => d.notificationId)) },
        {
          status: 'sent',
          reason: null,
          sentAt: new Date(),
          updatedAt: new Date(),
        },
      );
      for (const delivery of sending) {
        await this.deliveries.increment(
          { notificationId: delivery.notificationId },
          'attempts',
          1,
        );
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      for (const delivery of deliveries) {
        const attempts = delivery.attempts + 1;
        if (attempts >= this.options.maxAttempts) {
          await this.deliveries.update(delivery.notificationId, {
            status: 'failed',
            attempts,
            reason,
            updatedAt: new Date(),
          });
        } else {
          await this.deliveries.update(delivery.notificationId, {
            attempts,
            reason,
            nextAttemptAt: new Date(
              now.getTime() + this.options.backoffMs * 2 ** (attempts - 1),
            ),
            updatedAt: new Date(),
          });
        }
      }
      this.logger.warn(`A digest for ${recipient} failed: ${reason}`);
    }
  }

  private async finish(
    deliveries: EmailDeliveryEntity[],
    status: Extract<EmailDeliveryStatus, 'skipped'>,
    reason: string,
  ): Promise<void> {
    if (deliveries.length === 0) return;
    await this.deliveries.update(
      { notificationId: In(deliveries.map((d) => d.notificationId)) },
      { status, reason, updatedAt: new Date() },
    );
  }
}
