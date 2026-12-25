import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

import type {
  WorkerItem,
  WorkerJob,
  WorkerMessage,
  WorkerResult,
} from './render-worker.js';

export type RenderItem = WorkerItem;
export type RenderResult = WorkerResult;

export interface RenderJob {
  partials: Record<string, string>;
  refBase: string;
  root: unknown;
  items: RenderItem[];
}

export interface RendererLimits {
  /** How long one template may take (5 s). */
  templateMs: number;
  /** The worker's heap (64 MiB). */
  heapMb: number;
  /** Characters one template may render (20 MiB). */
  maxOutput: number;
}

export const RENDER_LIMITS: RendererLimits = {
  templateMs: 5000,
  heapMb: 64,
  maxOutput: 20 * 1024 * 1024,
};

/** How long a worker may take to start and take a job. */
const STARTUP_MS = 30_000;

/** A template that ran over the time or memory it's allowed: the whole render stops. */
export class RenderAborted extends Error {
  constructor(
    readonly item: string,
    reason: string,
  ) {
    super(`${item}: ${reason}`);
  }
}

/** The worker's file: compiled beside this one, or the source in tests. */
function workerFile(): string {
  const compiled = fileURLToPath(
    new URL('./render-worker.js', import.meta.url),
  );
  return existsSync(compiled)
    ? compiled
    : fileURLToPath(new URL('./render-worker.ts', import.meta.url));
}

/**
 * Renders templates in a worker thread of its own (`render-worker.ts`): one
 * per composition, so nothing outlives it, closed with `close()`. A
 * template taking longer than `templateMs`, or the worker running out of
 * heap, terminates it and fails the job (`RenderAborted`, naming the
 * template); the next job starts a new worker.
 */
export class Renderer {
  private worker: Worker | null = null;
  private nextId = 1;

  constructor(private readonly limits: RendererLimits = RENDER_LIMITS) {}

  async render(job: RenderJob): Promise<RenderResult[]> {
    if (job.items.length === 0) return [];
    const worker = this.start();
    const id = this.nextId++;
    return new Promise<RenderResult[]>((resolve, reject) => {
      let current = 0;
      let timer: NodeJS.Timeout | undefined;
      // Each template's time starts with its own 'start' message, so a new
      // worker's boot never counts against the first one; until then, the
      // worker has STARTUP_MS to answer.
      const arm = (ms: number, reason: string) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          fail(new RenderAborted(job.items[current].name, reason));
        }, ms);
      };
      const cleanup = () => {
        clearTimeout(timer);
        worker.off('message', onMessage);
        worker.off('error', onError);
        worker.off('exit', onExit);
      };
      const fail = (error: Error) => {
        cleanup();
        this.kill();
        reject(error);
      };
      const onMessage = (message: WorkerMessage) => {
        if (message.id !== id) return;
        if (message.type === 'start') {
          current = message.item;
          arm(
            this.limits.templateMs,
            `It took longer than ${this.limits.templateMs / 1000} s to render.`,
          );
        } else {
          cleanup();
          resolve(message.results);
        }
      };
      const onError = (error: Error & { code?: string }) => {
        fail(
          new RenderAborted(
            job.items[current]?.name ?? '',
            error.code === 'ERR_WORKER_OUT_OF_MEMORY'
              ? `It needed more than ${this.limits.heapMb} MiB to render.`
              : `Rendering failed (${error.message}).`,
          ),
        );
      };
      const onExit = () =>
        fail(
          new RenderAborted(
            job.items[current]?.name ?? '',
            'Rendering stopped.',
          ),
        );
      worker.on('message', onMessage);
      worker.on('error', onError);
      worker.on('exit', onExit);
      arm(STARTUP_MS, 'The renderer did not start.');
      const message: WorkerJob = {
        type: 'job',
        id,
        partials: job.partials,
        refBase: job.refBase,
        root: job.root,
        items: job.items,
        maxOutput: this.limits.maxOutput,
      };
      worker.postMessage(message);
    });
  }

  async close(): Promise<void> {
    this.kill();
  }

  private start(): Worker {
    if (!this.worker) {
      this.worker = new Worker(workerFile(), {
        resourceLimits: {
          maxOldGenerationSizeMb: this.limits.heapMb,
          maxYoungGenerationSizeMb: Math.max(
            4,
            Math.floor(this.limits.heapMb / 4),
          ),
        },
        env: {},
        stdout: true,
        stderr: true,
      });
      this.worker.unref();
    }
    return this.worker;
  }

  private kill(): void {
    const worker = this.worker;
    this.worker = null;
    if (worker) void worker.terminate();
  }
}
