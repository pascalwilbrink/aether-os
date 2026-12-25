import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { AttachmentFiles } from './attachment-files.js';
import { KnowledgeStore } from './knowledge.store.js';

export const FILE_SWEEP_OPTIONS = Symbol('FILE_SWEEP_OPTIONS');

export interface FileSweepOptions {
  /** How often queued files are deleted in Loculus; 0 turns the timer off (`sweep` runs it). */
  intervalMs: number;
  batchSize?: number;
}

const MAX_BACKOFF_MS = 6 * 3_600_000;

/**
 * Deletes in Loculus the files no attachment refers to any more
 * (`knowledge_file_deletions`, queued in the transaction that removed the
 * last one), outside any transaction. A failure is tried again later,
 * backing off up to 6 hours. Deleting is idempotent, so instances may
 * overlap.
 */
@Injectable()
export class KnowledgeFileSweeper
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(KnowledgeFileSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<number> | undefined;

  constructor(
    private readonly store: KnowledgeStore,
    private readonly files: AttachmentFiles,
    @Inject(FILE_SWEEP_OPTIONS) private readonly options: FileSweepOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs <= 0) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.sweep()
        .catch((error: unknown) => {
          this.logger.warn(`File sweep failed: ${String(error)}`);
          return 0;
        })
        .finally(() => {
          this.running = undefined;
        });
    }, this.options.intervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  /** One round: returns how many files were deleted. */
  async sweep(now = new Date()): Promise<number> {
    const due = await this.store.dueFileDeletions(
      now,
      this.options.batchSize ?? 50,
    );
    let deleted = 0;
    for (const entry of due) {
      try {
        await this.files.remove(entry.organizationId, entry.fileId);
        await this.store.deleteFileDeletion(entry.fileId);
        deleted++;
      } catch (error) {
        entry.attempts += 1;
        entry.lastError =
          error instanceof Error ? error.message : String(error);
        entry.nextAttemptAt = new Date(
          now.getTime() +
            Math.min(60_000 * 2 ** entry.attempts, MAX_BACKOFF_MS),
        );
        await this.store.saveFileDeletion(entry);
      }
    }
    return deleted;
  }
}
