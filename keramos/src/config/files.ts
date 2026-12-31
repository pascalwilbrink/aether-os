import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';
import { isMap, isScalar, parseDocument, stringify } from 'yaml';
import type { z } from 'zod';
import { UsageError } from '../errors.js';
import {
  type GlobalConfig,
  type WorkspaceConfig,
  zGlobalConfig,
  zWorkspaceConfig,
} from './schemas.js';

export const WORKSPACE_FILE = 'keramos.yaml';

/** Where the global file is: `$XDG_CONFIG_HOME/keramos`, `~/.config/keramos`, or `%APPDATA%\keramos` on Windows. */
export function globalConfigPath(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  home: string,
): string {
  const base =
    (platform === 'win32' ? env.APPDATA : undefined) ||
    env.XDG_CONFIG_HOME ||
    join(home, '.config');
  return join(base, 'keramos', 'config.yaml');
}

function read<T>(path: string, schema: z.ZodType<T>): T {
  const document = parseDocument(readFileSync(path, 'utf8'));
  if (document.errors.length > 0) {
    throw new UsageError(
      `${path} isn't valid YAML: ${document.errors[0]?.message ?? ''}`,
    );
  }
  const parsed = schema.safeParse(document.toJS() ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? issue.path.join('.') : 'the file';
    throw new UsageError(`${path}: ${where}: ${issue?.message ?? 'invalid'}`);
  }
  return parsed.data;
}

export function readGlobalConfig(path: string): GlobalConfig {
  return existsSync(path) ? read(path, zGlobalConfig) : {};
}

/** Written readable by the user only: it isn't secret, but it's theirs. */
export function writeGlobalConfig(path: string, config: GlobalConfig): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, stringify(zGlobalConfig.parse(config)), { mode: 0o600 });
}

/** The nearest `keramos.yaml`, looking upwards from `cwd`. */
export function findWorkspaceFile(cwd: string): string | undefined {
  let directory = cwd;
  for (;;) {
    const candidate = join(directory, WORKSPACE_FILE);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(directory);
    if (parent === directory || directory === parse(directory).root)
      return undefined;
    directory = parent;
  }
}

export function readWorkspaceConfig(path: string): WorkspaceConfig {
  return read(path, zWorkspaceConfig);
}

/**
 * Sets or removes one key in `keramos.yaml`, keeping the file's comments and
 * layout (it's committed and edited by people).
 */
export function updateWorkspaceConfig(
  path: string,
  key: keyof WorkspaceConfig,
  value: string | undefined,
): void {
  const document = parseDocument(readFileSync(path, 'utf8'));
  if (value === undefined) {
    // A comment above the first key is usually the file's own: keep it.
    const contents = document.contents;
    if (isMap(contents)) {
      const pair = contents.items.find(
        (item) => isScalar(item.key) && item.key.value === key,
      );
      const comment =
        pair && isScalar(pair.key) ? pair.key.commentBefore : undefined;
      if (comment && contents.items[0] === pair) {
        document.commentBefore = [document.commentBefore, comment]
          .filter(Boolean)
          .join('\n');
      }
    }
    document.delete(key);
  } else document.set(key, value);
  zWorkspaceConfig.parse(document.toJS() ?? {});
  writeFileSync(path, document.toString());
}
