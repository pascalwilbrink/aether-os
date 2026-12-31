import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  ExportFileTooLargeError,
  keptPartsOf,
  writeFileParts,
  ZIP_FILE_MAX_BYTES,
} from './file-parts.js';
import type { ExportFile } from './tenant-export.js';

const file = (path: string, size: number, gone = false): ExportFile => {
  const bytes = new Uint8Array(size).map((_, index) => (index * 7) % 251);
  return {
    path,
    sizeBytes: size,
    describe: { fileId: path },
    open: () =>
      Promise.resolve(
        gone
          ? null
          : (async function* () {
              yield bytes.subarray(0, Math.floor(size / 2));
              yield bytes.subarray(Math.floor(size / 2));
            })(),
      ),
  };
};

async function write(files: ExportFile[], maxBytes: number) {
  const zips: { fileName: string; entries: Record<string, Uint8Array> }[] = [];
  const written = await writeFileParts({
    files,
    maxBytes,
    fileName: (n) => `files-${n}.zip`,
    manifest: { service: 'loculus' },
    keep: async (part) => {
      const bytes = await readFile(part.path);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(
        part.sha256,
      );
      expect(bytes.byteLength).toBe(part.sizeBytes);
      zips.push({ fileName: part.fileName, entries: unzipSync(bytes) });
      return { ...part, fileId: `id-${part.fileName}` };
    },
  });
  return { written, zips };
}

const manifestOf = (entries: Record<string, Uint8Array>) =>
  JSON.parse(Buffer.from(entries['manifest.json']).toString()) as {
    part: number;
    service: string;
    files: { path: string; sizeBytes: number; sha256: string }[];
    missing: { path: string }[];
  };

describe('writeFileParts', () => {
  it('stores files as they are, in zips of at most the size asked for', async () => {
    const { written, zips } = await write(
      [file('a/1.bin', 3000), file('a/2.bin', 3000), file('b/3.bin', 3000)],
      12_000,
    );
    expect(written.files).toBe(3);
    expect(zips.map((zip) => zip.fileName)).toEqual([
      'files-1.zip',
      'files-2.zip',
    ]);
    expect(Object.keys(zips[0].entries).sort()).toEqual([
      'a/1.bin',
      'a/2.bin',
      'manifest.json',
    ]);
    const manifest = manifestOf(zips[0].entries);
    expect(manifest).toMatchObject({ part: 1, service: 'loculus' });
    expect(manifest.files[0]).toMatchObject({
      path: 'a/1.bin',
      sizeBytes: 3000,
      fileId: 'a/1.bin',
    });
    expect(manifest.files[0].sha256).toBe(
      createHash('sha256').update(zips[0].entries['a/1.bin']).digest('hex'),
    );
    expect(Object.keys(zips[1].entries).sort()).toEqual([
      'b/3.bin',
      'manifest.json',
    ]);
    expect(written.parts).toHaveLength(2);
  });

  it('puts a file larger than the limit alone in a zip, and lists missing ones', async () => {
    const { written, zips } = await write(
      [file('small', 10), file('large', 9000), file('gone', 10, true)],
      5000,
    );
    expect(written).toMatchObject({ files: 2, missing: 1 });
    expect(zips).toHaveLength(2);
    expect(Object.keys(zips[0].entries).sort()).toEqual([
      'manifest.json',
      'small',
    ]);
    expect(Object.keys(zips[1].entries)).toContain('large');
    expect(manifestOf(zips[1].entries).missing).toEqual([
      { path: 'gone', fileId: 'gone' },
    ]);
  });

  it('writes nothing without files', async () => {
    const { written, zips } = await write([], 5000);
    expect(written.parts).toEqual([]);
    expect(zips).toEqual([]);
  });

  it('refuses a file no zip can hold, with the zips kept so far', async () => {
    const error = await write(
      [
        file('first', 10),
        file('second', 10),
        { ...file('huge', 1), sizeBytes: ZIP_FILE_MAX_BYTES + 1 },
      ],
      10,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ExportFileTooLargeError);
    expect(keptPartsOf(error).map((part) => part.fileName)).toEqual([
      'files-1.zip',
    ]);
  });
});
