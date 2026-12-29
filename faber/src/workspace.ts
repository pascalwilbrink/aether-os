import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { parse } from 'yaml';

/** What kind of app a workspace package is, from its dependencies. */
export type PackageKind = 'nest-service' | 'next-app' | 'python-app' | 'other';

/** A package of the pnpm workspace (`pnpm-workspace.yaml`). */
export interface WorkspacePackage {
  /** The directory's name: the service's name (`polis`, `iris`). */
  name: string;
  /** Absolute path. */
  dir: string;
  /** Relative to the workspace root, with `/` (`ui/iris`). */
  path: string;
  kind: PackageKind;
  scripts: Record<string, string>;
}

/** The repository: its root and packages. */
export interface Workspace {
  root: string;
  packages: WorkspacePackage[];
}

export class WorkspaceError extends Error {}

/** The nearest directory at or above `from` with a `pnpm-workspace.yaml`. */
export function findWorkspaceRoot(from: string): string {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      return dir;
    }
    if (dirname(dir) === dir) {
      throw new WorkspaceError(
        `No pnpm-workspace.yaml at or above ${from}: run Faber inside the repository`,
      );
    }
  }
}

/** Reads the workspace's packages (only plain paths, as Aether-os lists them). */
export async function readWorkspace(from: string): Promise<Workspace> {
  const root = findWorkspaceRoot(from);
  const config = parse(
    await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8'),
  ) as { packages?: unknown };
  const paths = Array.isArray(config.packages)
    ? config.packages.filter(
        (entry): entry is string => typeof entry === 'string',
      )
    : [];
  const packages: WorkspacePackage[] = [];
  for (const path of paths) {
    if (/[*!]/.test(path)) {
      throw new WorkspaceError(
        `pnpm-workspace.yaml: Faber reads plain package paths, not patterns (${path})`,
      );
    }
    const dir = join(root, path);
    const manifest = JSON.parse(
      await readFile(join(dir, 'package.json'), 'utf8'),
    ) as {
      dependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    const dependencies = manifest.dependencies ?? {};
    packages.push({
      name: basename(dir),
      dir,
      path,
      kind: dependencies['@nestjs/core']
        ? 'nest-service'
        : dependencies.next
          ? 'next-app'
          : existsSync(join(dir, 'pyproject.toml'))
            ? 'python-app'
            : 'other',
      scripts: manifest.scripts ?? {},
    });
  }
  return { root, packages };
}

/** The package for a service name; an error naming the services there are. */
export function findPackage(
  workspace: Workspace,
  service: string,
): WorkspacePackage {
  const found = workspace.packages.find((entry) => entry.name === service);
  if (!found) {
    const services = workspace.packages
      .filter((entry) => entry.kind !== 'other')
      .map((entry) => entry.name)
      .join(', ');
    throw new WorkspaceError(
      `No service ${service} in the workspace (services: ${services})`,
    );
  }
  return found;
}
