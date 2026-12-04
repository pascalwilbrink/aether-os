import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { FILES_OPTIONS, type FilesOptions } from './files.options.js';
import { FilesService } from './files.service.js';

/**
 * Deletes files still pending `PENDING_FILE_TTL_HOURS` after they were
 * declared (an upload that never finished, a client that gave up), with
 * whatever was uploaded for them, every `PENDING_FILE_SWEEP_INTERVAL_MS`
 * (0: never; tests call `sweep`). Several instances may sweep at once:
 * each file is deleted by one of them.
 */
@Injectable()
export class PendingFileSweeper
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(PendingFileSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private sweeping: Promise<unknown> | undefined;

  constructor(
    private readonly files: FilesService,
    @Inject(FILES_OPTIONS) private readonly options: FilesOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.sweepIntervalMs > 0) {
      this.timer = setInterval(() => {
        this.sweeping ??= this.sweep()
          .then((deleted) => {
            if (deleted > 0) {
              this.logger.log(`Deleted ${deleted} file(s) never completed`);
            }
          })
          .catch((error: unknown) =>
            this.logger.warn(
              `Sweeping pending files failed: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
          .finally(() => {
            this.sweeping = undefined;
          });
      }, this.options.sweepIntervalMs);
      this.timer.unref();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.sweeping;
  }

  /** Deletes every file pending for longer than the TTL; how many. */
  async sweep(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - this.options.pendingTtlMs);
    let deleted = 0;
    for (;;) {
      const batch = await this.files.deletePendingBefore(before, 100);
      deleted += batch;
      if (batch < 100) {
        return deleted;
      }
    }
  }
}
