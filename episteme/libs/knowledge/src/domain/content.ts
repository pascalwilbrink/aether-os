import { createHash } from 'node:crypto';

import { createTwoFilesPatch } from 'diff';

/**
 * A version's content as stored and checksummed: Markdown with `\n` line
 * endings, so the same text always has the same checksum.
 */
export function canonicalContent(content: string): string {
  return content.replace(/\r\n?/g, '\n');
}

/** An attachment as the checksum covers it. */
export interface ChecksummedFile {
  fileName: string;
  sha256: string;
}

/**
 * SHA-256 of the canonical content, hex: what approvals and indexing are
 * keyed by. A version with fields (a concept's) covers their canonical JSON
 * too, before the Markdown, and one with ready attachments their names and
 * SHA-256s (sorted) after it; without either it's the Markdown's alone, as
 * it always was.
 */
export function checksumOf(
  content: string,
  fields: unknown = null,
  files: readonly ChecksummedFile[] = [],
): string {
  const hash = createHash('sha256');
  if (fields !== null && fields !== undefined) {
    hash.update(canonicalJson(fields)).update('\n\u0000\n');
  }
  hash.update(canonicalContent(content));
  if (files.length > 0) {
    const sorted = files
      .map(({ fileName, sha256 }) => ({ fileName, sha256 }))
      .sort((a, b) =>
        a.sha256 === b.sha256
          ? a.fileName.localeCompare(b.fileName)
          : a.sha256 < b.sha256
            ? -1
            : 1,
      );
    hash.update('\n\u0000\n').update(canonicalJson(sorted));
  }
  return hash.digest('hex');
}

/** JSON with object keys sorted, so equal values always serialize alike. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : item,
  );
}

interface Diffable {
  number: number;
  content: string;
  fields?: unknown;
}

/** What a version's diff compares: its fields (as indented JSON) above its Markdown. */
function diffText(version: Diffable): string {
  if (version.fields === null || version.fields === undefined) {
    return version.content;
  }
  const fields = JSON.stringify(
    JSON.parse(canonicalJson(version.fields)),
    null,
    2,
  );
  return `${fields}\n---\n${version.content}`;
}

/** A unified diff from one version's Markdown (and fields) to another's; empty when they're the same. */
export function unifiedDiff(from: Diffable, to: Diffable): string {
  const before = diffText(from);
  const after = diffText(to);
  if (before === after) {
    return '';
  }
  return createTwoFilesPatch(
    `version ${from.number}`,
    `version ${to.number}`,
    before,
    after,
    undefined,
    undefined,
    { context: 3 },
  );
}
