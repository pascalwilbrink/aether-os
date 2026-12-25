import { createHash } from 'node:crypto';

import { unzipSync, zipSync, type Zippable } from 'fflate';

/**
 * Every entry's time: 1980-01-01 00:00, the earliest a zip holds, in the
 * local time zone because zip times are local (fflate reads them with
 * local getters), so the same files make the same bytes anywhere.
 */
const ENTRY_TIME = new Date(1980, 0, 1, 0, 0, 0);

/**
 * The files as one zip: sorted by path, a fixed time, deflated at a fixed
 * level, so the same files always make the same bytes (and checksum).
 */
export function zipPackage(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const zippable: Zippable = {};
  for (const path of [...files.keys()].sort()) {
    zippable[path] = [
      files.get(path) as Uint8Array,
      { mtime: ENTRY_TIME, level: 6 },
    ];
  }
  return zipSync(zippable);
}

/** A zip's files by path. */
export function unzipPackage(zip: Uint8Array): Map<string, Uint8Array> {
  return new Map(Object.entries(unzipSync(zip)));
}

/** The bytes' SHA-256, in hex. */
export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
