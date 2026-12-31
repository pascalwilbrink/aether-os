import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ExportFile, TenantExportPartFile } from './tenant-export.js';
import { ZipWriter } from './zip-writer.js';

/**
 * A file can't go into a zip without ZIP64 (which the writer doesn't
 * write): over 4 GiB, less room for the zip's own records.
 */
export const ZIP_FILE_MAX_BYTES = 0xffff_ffff - 1024 ** 2;

/** One file is larger than a zip can hold: the part fails `too-large`. */
export class ExportFileTooLargeError extends Error {
  constructor(path: string, sizeBytes: number) {
    super(`${path} is ${sizeBytes} bytes, more than a zip holds`);
    this.name = 'ExportFileTooLargeError';
  }
}

/** A zip of file bytes, written and waiting to be kept. */
export interface WrittenFilePart {
  path: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
}

/** A zip's records per entry (local header, data descriptor, central record) beside the name. */
const ENTRY_OVERHEAD = 30 + 16 + 46 + 64;
/** What a file adds to the manifest, about. */
const MANIFEST_PER_FILE = 512;
const MANIFEST_BASE = 4096;
const encoder = new TextEncoder();

interface OpenPart {
  number: number;
  dir: string;
  zip: ZipWriter;
  path: string;
  estimate: number;
  files: Record<string, unknown>[];
  missing: Record<string, unknown>[];
}

/**
 * Files' bytes in zips of at most `maxBytes` each (a file larger than that
 * alone in its own), stored as they are, each with a `manifest.json` of its
 * files (path, size, SHA-256 as read, and what the service describes) and
 * those whose bytes were gone. One zip on disk at a time: each is handed to
 * `keep` (Loculus) and deleted before the next is written.
 */
export async function writeFileParts(options: {
  files: Iterable<ExportFile> | AsyncIterable<ExportFile>;
  maxBytes: number;
  /** The zip's file name, from its number (from 1). */
  fileName: (number: number) => string;
  manifest: Record<string, unknown>;
  keep: (part: WrittenFilePart) => Promise<TenantExportPartFile>;
}): Promise<{ parts: TenantExportPartFile[]; files: number; missing: number }> {
  const parts: TenantExportPartFile[] = [];
  let files = 0;
  let missing = 0;
  let current: OpenPart | null = null;
  try {
    for await (const file of options.files) {
      if (file.sizeBytes > ZIP_FILE_MAX_BYTES) {
        throw new ExportFileTooLargeError(file.path, file.sizeBytes);
      }
      const bytes = await file.open();
      if (bytes === null) {
        current ??= await open(parts.length + 1, options.fileName);
        current.missing.push({ path: file.path, ...file.describe });
        current.estimate += MANIFEST_PER_FILE;
        missing++;
        continue;
      }
      const name = encoder.encode(file.path).byteLength;
      const cost =
        file.sizeBytes + ENTRY_OVERHEAD + 2 * name + MANIFEST_PER_FILE;
      if (
        current &&
        current.files.length + current.missing.length > 0 &&
        current.estimate + cost > options.maxBytes
      ) {
        parts.push(await close(current, options));
        current = null;
      }
      current ??= await open(parts.length + 1, options.fileName);
      const entry = current.zip.entry(file.path, { store: true });
      const hash = createHash('sha256');
      let sizeBytes = 0;
      for await (const chunk of bytes) {
        hash.update(chunk);
        sizeBytes += chunk.byteLength;
        await entry.push(chunk);
      }
      await entry.end();
      current.files.push({
        path: file.path,
        sizeBytes,
        sha256: hash.digest('hex'),
        ...file.describe,
      });
      current.estimate += cost;
      files++;
    }
    if (current) {
      parts.push(await close(current, options));
      current = null;
    }
    return { parts, files, missing };
  } catch (error) {
    if (current) {
      current.zip.abort();
      await rm(current.dir, { recursive: true, force: true });
    }
    throw Object.assign(error as object, { keptParts: parts });
  }
}

/** The zips already kept when writing failed: the caller removes them. */
export const keptPartsOf = (error: unknown): TenantExportPartFile[] =>
  (error as { keptParts?: TenantExportPartFile[] } | null)?.keptParts ?? [];

async function open(
  number: number,
  fileName: (number: number) => string,
): Promise<OpenPart> {
  const dir = await mkdtemp(join(tmpdir(), 'aether-export-files-'));
  const path = join(dir, fileName(number));
  return {
    number,
    dir,
    zip: new ZipWriter(path),
    path,
    estimate: MANIFEST_BASE,
    files: [],
    missing: [],
  };
}

async function close(
  part: OpenPart,
  options: {
    fileName: (number: number) => string;
    manifest: Record<string, unknown>;
    keep: (part: WrittenFilePart) => Promise<TenantExportPartFile>;
  },
): Promise<TenantExportPartFile> {
  try {
    const entry = part.zip.entry('manifest.json');
    await entry.push(
      encoder.encode(
        `${JSON.stringify(
          {
            format: 1,
            ...options.manifest,
            part: part.number,
            files: part.files,
            missing: part.missing,
          },
          null,
          2,
        )}\n`,
      ),
    );
    await entry.end();
    const { sha256, sizeBytes } = await part.zip.finish();
    return await options.keep({
      path: part.path,
      fileName: options.fileName(part.number),
      sha256,
      sizeBytes,
    });
  } finally {
    await rm(part.dir, { recursive: true, force: true });
  }
}
