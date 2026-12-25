import { LIMITS, type PackageProblem } from './package-format.js';

/** A package's files as they're sent: text or base64. */
export interface PackageFileInput {
  path: string;
  content: string;
  encoding?: 'utf8' | 'base64';
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f]/;

/** Why a path can't be in a package, or null. */
export function pathProblem(path: string): string | null {
  if (path.length > LIMITS.pathLength) {
    return `is longer than ${LIMITS.pathLength} characters`;
  }
  if (CONTROL.test(path)) return 'has control characters';
  if (path.includes('\\')) return 'uses \\ (separate directories with /)';
  if (path.startsWith('/')) return 'is absolute (paths are relative)';
  const segments = path.split('/');
  if (segments.some((segment) => segment === '')) {
    return 'has an empty segment (// or a trailing /)';
  }
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    return 'has . or .. in it';
  }
  return null;
}

/** Whether a path has a hidden file or directory (`.env`, `.github/x`). */
export function isHidden(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'));
}

/**
 * The files' bytes by path, every problem added to `problems`: paths, the
 * same path twice, base64 that isn't, the number of files and their size.
 */
export function decodeFiles(
  files: readonly PackageFileInput[],
  problems: PackageProblem[],
): Map<string, Uint8Array> {
  const decoded = new Map<string, Uint8Array>();
  if (files.length > LIMITS.files) {
    problems.push({
      path: '',
      message: `The package has ${files.length} files; at most ${LIMITS.files}.`,
    });
  }
  let total = 0;
  for (const file of files) {
    const problem = pathProblem(file.path);
    if (problem) {
      problems.push({ path: file.path, message: `The path ${problem}.` });
      continue;
    }
    if (decoded.has(file.path)) {
      problems.push({ path: file.path, message: 'The file is there twice.' });
      continue;
    }
    let bytes: Uint8Array;
    if (file.encoding === 'base64') {
      const text = file.content.replace(/\s+/g, '');
      if (text.length % 4 !== 0 || !BASE64.test(text)) {
        problems.push({
          path: file.path,
          message: "The content isn't base64.",
        });
        continue;
      }
      bytes = new Uint8Array(Buffer.from(text, 'base64'));
    } else {
      bytes = new Uint8Array(Buffer.from(file.content, 'utf8'));
    }
    total += bytes.byteLength;
    decoded.set(file.path, bytes);
  }
  if (total > LIMITS.totalBytes) {
    problems.push({
      path: '',
      message: `The package's files are ${total} bytes; at most ${LIMITS.totalBytes} (10 MiB).`,
    });
  }
  return decoded;
}

/** A directory named in the manifest, as a path prefix (`templates/`), or null when it isn't one. */
export function directoryPrefix(directory: string): string | null {
  const trimmed = directory.replace(/\/+$/, '');
  if (trimmed === '' || pathProblem(trimmed)) return null;
  return `${trimmed}/`;
}

/** UTF-8 text, or null when the bytes aren't. */
export function textOf(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
