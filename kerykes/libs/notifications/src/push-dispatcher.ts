import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, type Repository } from 'typeorm';

import { Directory } from '@kerykes/directory';

import {
  NOTIFICATIONS_OPTIONS,
  type NotificationsOptions,
} from './notifications.options.js';
import { NotificationsService } from './notifications.service.js';
import { PushDeliveryEntity } from './push-delivery.entity.js';
import { PushSender, shortToken } from './push-sender.js';
import { PushSubscriptionsService } from './push-subscriptions.service.js';

const LEASE_MS = 5 * 60_000;
const BATCH = 20;
/** A push later than this is worth less than the inbox (../docs/push.md, The payload). */
export const PUSH_TTL_SECONDS = 3600;

/**
 * Sends the waiting pushes (../docs/push.md, Sending), every
 * `PUSH_POLL_INTERVAL_MS`, on every instance: each claims a batch with a
 * lease (`FOR UPDATE SKIP LOCKED`), checks the recipient may still be told
 * and is an active user, and sends to each of their subscriptions at that
 * moment. A dead token removes its subscription; a send to retry keeps its
 * installation for the next try (`PUSH_RETRY_BACKOFF_MS`, doubled, or FCM's
 * `Retry-After`), until `PUSH_MAX_ATTEMPTS`. Older than the TTL: `expired`.
 */
@Injectable()
export class PushDispatcher
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(PushDispatcher.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;

  constructor(
    @InjectRepository(PushDeliveryEntity)
    private readonly deliveries: Repository<PushDeliveryEntity>,
    private readonly notifications: NotificationsService,
    private readonly subscriptions: PushSubscriptionsService,
    private readonly directory: Directory,
    private readonly sender: PushSender,
    @Inject(NOTIFICATIONS_OPTIONS)
    private readonly options: NotificationsOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.pushEnabled && this.options.pushPollIntervalMs > 0) {
      this.timer = setInterval(() => {
        if (!this.running) {
          this.running = this.tick()
            .catch((error: unknown) =>
              this.logger.error(`Sending pushes failed: ${String(error)}`),
            )
            .finally(() => (this.running = null));
        }
      }, this.options.pushPollIntervalMs);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** One round: claims what's due and sends it; how many were handled. */
  async tick(now = new Date()): Promise<number> {
    const claimed = await this.claim(now);
    for (const delivery of claimed) {
      await this.deliver(delivery, now);
    }
    return claimed.length;
  }

  private claim(now: Date): Promise<PushDeliveryEntity[]> {
    return this.deliveries.manager.transaction(async (manager) => {
      const repository = manager.getRepository(PushDeliveryEntity);
      const due = await repository.find({
        where: { status: 'pending', nextAttemptAt: LessThanOrEqual(now) },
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

  private async deliver(
    delivery: PushDeliveryEntity,
    now: Date,
  ): Promise<void> {
    if (
      now.getTime() - delivery.createdAt.getTime() >
      PUSH_TTL_SECONDS * 1000
    ) {
      return this.finish(delivery, 'expired', 'older than its time to live');
    }
    const notification = await this.notifications.find(delivery.notificationId);
    if (!notification) {
      return this.finish(delivery, 'skipped', 'the notification is gone');
    }
    let subscriptions;
    try {
      if (!(await this.notifications.mayReceive(notification))) {
        return this.finish(delivery, 'skipped', 'no longer has access');
      }
      const user = await this.directory.user(notification.recipient);
      if (!user || user.status !== 'active') {
        return this.finish(delivery, 'skipped', 'not an active user');
      }
      subscriptions = await this.subscriptions.ofUser(notification.recipient);
    } catch (error) {
      // Polis or Pistis unreachable: try again later.
      return this.retry(delivery, now, String(error), delivery.remaining);
    }
    const remaining = delivery.remaining;
    const targets = remaining
      ? subscriptions.filter((s) => remaining.includes(s.installationId))
      : subscriptions;
    if (targets.length === 0) {
      return remaining
        ? this.sent(delivery)
        : this.finish(delivery, 'skipped', 'no phone subscribed');
    }

    const failed: string[] = [];
    let retryAfterMs = 0;
    let lastReason = '';
    for (const subscription of targets) {
      const result = await this.sender.send({
        token: subscription.token,
        data: {
          v: '1',
          notificationId: notification.id,
          type: notification.type,
          organizationId: notification.organizationId,
          link: notification.link,
        },
        priority: delivery.priority,
        ttlSeconds: PUSH_TTL_SECONDS,
        collapseKey: notification.id,
      });
      switch (result.kind) {
        case 'sent':
          break;
        case 'unregistered':
          await this.subscriptions.removeDead(
            subscription.installationId,
            subscription.token,
          );
          break;
        case 'retry':
          failed.push(subscription.installationId);
          retryAfterMs = Math.max(retryAfterMs, result.retryAfterMs ?? 0);
          lastReason = result.reason;
          break;
        case 'rejected':
          // Ours to fix, not the phone's: logged, never retried.
          this.logger.error(
            `Push ${notification.id} to ${shortToken(subscription.token)} refused: ${result.reason}`,
          );
          break;
      }
    }
    if (failed.length === 0) {
      return this.sent(delivery);
    }
    return this.retry(delivery, now, lastReason, failed, retryAfterMs);
  }

  private async retry(
    delivery: PushDeliveryEntity,
    now: Date,
    reason: string,
    remaining: string[] | null,
    retryAfterMs = 0,
  ): Promise<void> {
    const attempts = delivery.attempts + 1;
    if (attempts >= this.options.pushMaxAttempts) {
      this.logger.warn(
        `Push for notification ${delivery.notificationId} failed for good: ${reason}`,
      );
      await this.deliveries.update(delivery.notificationId, {
        status: 'failed',
        attempts,
        remaining,
        reason,
        updatedAt: new Date(),
      });
      return;
    }
    const backoff = this.options.pushBackoffMs * 2 ** (attempts - 1);
    await this.deliveries.update(delivery.notificationId, {
      attempts,
      remaining,
      reason,
      nextAttemptAt: new Date(now.getTime() + Math.max(backoff, retryAfterMs)),
      updatedAt: new Date(),
    });
  }

  private async sent(delivery: PushDeliveryEntity): Promise<void> {
    await this.deliveries.update(delivery.notificationId, {
      status: 'sent',
      attempts: delivery.attempts + 1,
      remaining: null,
      reason: null,
      sentAt: new Date(),
      updatedAt: new Date(),
    });
  }

  private async finish(
    delivery: PushDeliveryEntity,
    status: 'skipped' | 'expired',
    reason: string,
  ): Promise<void> {
    await this.deliveries.update(delivery.notificationId, {
      status,
      reason,
      updatedAt: new Date(),
    });
  }
}
