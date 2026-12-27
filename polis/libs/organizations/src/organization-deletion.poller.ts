import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { OrganizationDeletionService } from './organization-deletion.service.js';

export const ORGANIZATION_DELETION_POLLER_OPTIONS = Symbol(
  'ORGANIZATION_DELETION_POLLER_OPTIONS',
);

export interface OrganizationDeletionPollerOptions {
  /** How often due deletions are looked for; 0: never (tests call `tick`). */
  intervalMs: number;
}

const BATCH = 20;
/** Slugs of deleted organizations stay taken this long. */
const SLUG_RESERVED_DAYS = 90;

/**
 * Deletes organizations whose grace period is over (docs/deletion.md), and
 * frees the slugs of those deleted long ago, every
 * `ORGANIZATION_DELETION_INTERVAL_MS`; instances share the work.
 */
@Injectable()
export class OrganizationDeletionPoller
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OrganizationDeletionPoller.name);
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<unknown> | undefined;

  constructor(
    private readonly deletions: OrganizationDeletionService,
    @Inject(ORGANIZATION_DELETION_POLLER_OPTIONS)
    private readonly options: OrganizationDeletionPollerOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs > 0) {
      this.timer = setInterval(() => {
        this.ticking ??= this.tick()
          .catch((error: unknown) =>
            this.logger.warn(
              `Deleting organizations failed: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
          .finally(() => {
            this.ticking = undefined;
          });
      }, this.options.intervalMs);
      this.timer.unref();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.ticking;
  }

  /** Deletes every organization due at `now`; how many. */
  async tick(now = new Date()): Promise<number> {
    let deleted = 0;
    for (;;) {
      const count = await this.deletions.deleteDue(now, BATCH);
      deleted += count;
      if (count < BATCH) break;
    }
    await this.deletions.releaseSlugs(now, SLUG_RESERVED_DAYS);
    return deleted;
  }
}
