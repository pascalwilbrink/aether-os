import type { ApiTypes } from '@archeion/core';

/**
 * A glob as a regular expression: `**` any number of directories, `*` and
 * `?` within one segment, everything else literal.
 */
export function globToRegExp(glob: string): RegExp {
  let pattern = '';
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/';
      pattern += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (char === '*') {
      pattern += '[^/]*';
    } else if (char === '?') {
      pattern += '[^/]';
    } else {
      pattern += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${pattern}$`);
}

/** What happens when a file's path exists where it's written: the first rule matching it, else the files' own mode. */
export function conflictMode(
  spec: ApiTypes.FilesSpec,
  path: string,
): ApiTypes.ConflictMode {
  for (const rule of spec.rules ?? []) {
    if (globToRegExp(rule.path).test(path)) return rule.conflicts;
  }
  return spec.conflicts ?? 'refuse';
}
