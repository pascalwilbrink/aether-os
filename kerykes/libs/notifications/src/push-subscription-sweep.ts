import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  NOTIFICATIONS_OPTIONS,
  type NotificationsOptions,
} from './notifications.options.js';
import { PushSubscriptionEntity } from './push-subscription.entity.js';

const BATCH = 500;
const DAY_MS = 86_400_000;

/**
 * Removes push subscriptions not seen for `PUSH_SUBSCRIPTION_MAX_IDLE_DAYS`
 * (`../docs/push.md`, Last seen and cleanup), every `PUSH_SWEEP_INTERVAL_MS`
 * on every instance, in batches each claims with `FOR UPDATE SKIP LOCKED`.
 */
@Injectable()
export class PushSubscriptionSweep
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(PushSubscriptionSweep.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;

  constructor(
    @InjectRepository(PushSubscriptionEntity)
    private readonly subscriptions: Repository<PushSubscriptionEntity>,
    @Inject(NOTIFICATIONS_OPTIONS)
    private readonly options: NotificationsOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.pushSweepIntervalMs > 0) {
      this.timer = setInterval(() => {
        if (!this.running) {
          this.running = this.tick()
            .catch((error: unknown) =>
              this.logger.error(
                `Sweeping push subscriptions failed: ${String(error)}`,
              ),
            )
            .finally(() => (this.running = null));
        }
      }, this.options.pushSweepIntervalMs);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** Every idle subscription removed; how many. */
  async tick(now = new Date()): Promise<number> {
    const before = new Date(
      now.getTime() - this.options.pushSubscriptionMaxIdleDays * DAY_MS,
    );
    let removed = 0;
    for (;;) {
      // A CTE, so the result is rows (TypeORM gives a bare DELETE's as
      // [rows, count]).
      const [{ n }] = (await this.subscriptions.query(
        `WITH removed AS (
           DELETE FROM push_subscriptions WHERE id IN (
             SELECT id FROM push_subscriptions WHERE last_seen_at < $1
             ORDER BY last_seen_at LIMIT $2 FOR UPDATE SKIP LOCKED
           ) RETURNING id
         ) SELECT count(*)::int AS n FROM removed`,
        [before, BATCH],
      )) as [{ n: number }];
      removed += n;
      if (n < BATCH) return removed;
    }
  }
}
