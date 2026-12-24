import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { AUDIT_OPTIONS, type AuditOptions } from './audit.options.js';
import { AuditService } from './audit.service.js';

const BATCH = 1000;

/**
 * Deletes entries past their retention (`AUDIT_RETENTION_DAYS`) every
 * `AUDIT_PRUNE_INTERVAL_MS`, a batch at a time; instances share the work.
 */
@Injectable()
export class AuditPruner
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(AuditPruner.name);
  private timer: NodeJS.Timeout | undefined;
  private pruning: Promise<unknown> | undefined;

  constructor(
    private readonly audit: AuditService,
    @Inject(AUDIT_OPTIONS) private readonly options: AuditOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.pruneIntervalMs > 0) {
      this.timer = setInterval(() => {
        this.pruning ??= this.prune()
          .then((deleted) => {
            if (deleted > 0) {
              this.logger.log(
                `Deleted ${deleted} audit entries past retention`,
              );
            }
          })
          .catch((error: unknown) =>
            this.logger.warn(
              `Pruning the audit log failed: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
          .finally(() => {
            this.pruning = undefined;
          });
      }, this.options.pruneIntervalMs);
      this.timer.unref();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.pruning;
  }

  /** Deletes every entry older than the retention; how many. */
  async prune(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - this.options.retentionMs);
    let deleted = 0;
    for (;;) {
      const batch = await this.audit.deleteBefore(before, BATCH);
      deleted += batch;
      if (batch < BATCH) {
        return deleted;
      }
    }
  }
}
