import { createHash } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import { once } from 'node:events';

import { Zip, ZipDeflate } from 'fflate';

/** What was written: its SHA-256 (hex) and size. */
export interface WrittenZip {
  sha256: string;
  sizeBytes: number;
}

/** One entry being written: push its bytes, then end it. */
export interface ZipEntry {
  push(bytes: Uint8Array): Promise<void>;
  end(): Promise<void>;
}

/**
 * A zip streamed to a file, entry after entry, deflated, hashed as it's
 * written: an export's rows never sit in memory all at once.
 */
export class ZipWriter {
  private readonly stream: WriteStream;
  private readonly hash = createHash('sha256');
  private readonly zip: Zip;
  private sizeBytes = 0;
  private failure: Error | undefined;
  private readonly done: Promise<void>;
  private resolveDone!: () => void;

  constructor(path: string) {
    this.stream = createWriteStream(path);
    this.stream.on('error', (error) => {
      this.failure = error;
    });
    this.done = new Promise((resolve) => {
      this.resolveDone = resolve;
    });
    this.zip = new Zip((error, chunk, final) => {
      if (error) {
        this.failure = error;
        this.resolveDone();
        return;
      }
      this.hash.update(chunk);
      this.sizeBytes += chunk.byteLength;
      this.stream.write(chunk);
      if (final) this.resolveDone();
    });
  }

  entry(name: string): ZipEntry {
    const file = new ZipDeflate(name, { level: 6 });
    this.zip.add(file);
    return {
      push: async (bytes) => {
        this.check();
        file.push(bytes, false);
        await this.drain();
      },
      end: async () => {
        this.check();
        file.push(new Uint8Array(0), true);
        await this.drain();
      },
    };
  }

  /** Ends the zip and the file. */
  async finish(): Promise<WrittenZip> {
    this.zip.end();
    await this.done;
    this.check();
    this.stream.end();
    await once(this.stream, 'finish');
    this.check();
    return { sha256: this.hash.digest('hex'), sizeBytes: this.sizeBytes };
  }

  /** Stops writing (after a failure); the file is the caller's to delete. */
  abort(): void {
    this.zip.terminate();
    this.stream.destroy();
  }

  private async drain(): Promise<void> {
    if (this.stream.writableNeedDrain) await once(this.stream, 'drain');
  }

  private check(): void {
    if (this.failure) throw this.failure;
  }
}
