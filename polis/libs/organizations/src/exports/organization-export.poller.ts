import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { OrganizationExportWorker } from './organization-export.worker.js';

export const ORGANIZATION_EXPORT_POLLER_OPTIONS = Symbol(
  'ORGANIZATION_EXPORT_POLLER_OPTIONS',
);

export interface OrganizationExportPollerOptions {
  /** How often exports are worked on; 0: never (tests call `tick`). */
  intervalMs: number;
}

/** Runs `OrganizationExportWorker.tick` every `ORGANIZATION_EXPORT_INTERVAL_MS`. */
@Injectable()
export class OrganizationExportPoller
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OrganizationExportPoller.name);
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<unknown> | undefined;

  constructor(
    private readonly worker: OrganizationExportWorker,
    @Inject(ORGANIZATION_EXPORT_POLLER_OPTIONS)
    private readonly options: OrganizationExportPollerOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs <= 0) return;
    this.timer = setInterval(() => {
      this.ticking ??= this.worker
        .tick()
        .catch((error: unknown) =>
          this.logger.warn(
            `Exports failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
        .finally(() => {
          this.ticking = undefined;
        });
    }, this.options.intervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.ticking;
  }
}
