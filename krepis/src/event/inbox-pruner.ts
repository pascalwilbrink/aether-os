import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import { RABBITMQ_OPTIONS, type RabbitMqOptions } from './events.options.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Deletes inbox rows (the events a service has handled) older than
 * `inboxRetentionMs`, every `inboxPruneIntervalMs`, in batches. The inbox
 * only has to remember an event for as long as it can be delivered again:
 * retries take minutes, so the default (30 days) leaves room for messages
 * parked in a dead-letter queue and replayed by hand. A message replayed
 * after its row is gone is handled again; a command answers it as a repeat
 * if its handler kept the outcome. Several instances may prune at once.
 */
@Injectable()
export class InboxPruner implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(InboxPruner.name);
  private readonly settings: {
    intervalMs: number;
    retentionMs: number;
    batchSize: number;
  };
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<unknown> | undefined;

  constructor(
    @Inject(RABBITMQ_OPTIONS) options: RabbitMqOptions,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    this.settings = {
      intervalMs: options.inboxPruneIntervalMs ?? HOUR_MS,
      retentionMs: options.inboxRetentionMs ?? 30 * DAY_MS,
      batchSize: 1000,
    };
  }

  onApplicationBootstrap(): void {
    if (this.settings.intervalMs > 0) {
      this.timer = setInterval(() => this.tick(), this.settings.intervalMs);
      this.timer.unref();
    }
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /** Deletes every row older than the retention period; how many. */
  async prune(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - this.settings.retentionMs);
    let deleted = 0;
    for (;;) {
      // In batches, so one run never holds many row locks or a long
      // transaction on a large inbox.
      const [, affected]: [unknown, number] = await this.dataSource.query(
        `DELETE FROM inbox WHERE event_id IN (
           SELECT event_id FROM inbox WHERE received_at < $1 LIMIT $2
           FOR UPDATE SKIP LOCKED
         )`,
        [before, this.settings.batchSize],
      );
      deleted += affected;
      if (affected < this.settings.batchSize) {
        return deleted;
      }
    }
  }

  private tick(): void {
    if (this.running) {
      return;
    }
    this.running = this.prune()
      .catch((error: unknown) =>
        this.logger.warn(
          `Pruning the inbox failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
      .finally(() => {
        this.running = undefined;
      });
  }
}
