import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';

import { runAsPrincipal, type Env, type Principal } from '@archeion/core';
import {
  checkPackage,
  packageArchive,
  type PackageFileInput,
} from '@archeion/packages';

import type { CatalogKind } from './catalog-kind.js';
import { CatalogVersionsService } from './catalog-versions.service.js';
import { CatalogService } from './catalog.service.js';
import { SHARED_CATALOG } from './shared-catalog.js';

/** Who the shared catalog's items and versions are created and published by. */
const LOADER: Principal = {
  sub: 'archeion',
  subType: 'service',
  organizationId: null,
  organizationRoles: [],
  projectRoles: {},
  projectId: null,
  taskId: null,
  taskTreeId: null,
  agentId: null,
  agentVersionId: null,
  sessionId: null,
  actor: null,
  scopes: [],
};

/** Instances starting together load the shared catalog one at a time. */
const LOCK_KEY = 'archeion.shared-catalog';

interface SharedPackage {
  directory: string;
  kind: CatalogKind;
  name: string;
  version: string;
  type?: 'resource' | 'files';
  files: PackageFileInput[];
}

type Outcome = 'added' | 'unchanged' | 'waiting';

/**
 * Loads the shared catalog (`../../docs/archeion.md`, The shared catalog)
 * when Archeion starts: every package directory under `SHARED_CATALOG_DIR`
 * (by default the examples Archeion ships with, `examples/`; `none` turns
 * it off) becomes a shared template or starter kit, its version added and
 * published unless it's there already. Templates come first, then kits,
 * again while one waits for a dependency another publishes. Published
 * versions never change: a package changed without a new version is
 * reported and left alone, and versions no longer in the directory stay
 * (tasks and plans pin them). A package that can't be loaded is logged;
 * Archeion starts all the same.
 */
@Injectable()
export class SharedCatalogLoader implements OnApplicationBootstrap {
  private readonly logger = new Logger(SharedCatalogLoader.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly dataSource: DataSource,
    private readonly catalog: CatalogService,
    private readonly versions: CatalogVersionsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const directory = sharedCatalogDirectory(
      this.config.get('SHARED_CATALOG_DIR', { infer: true }),
    );
    if (directory) await this.load(directory);
  }

  /** Loads every package under `directory`; returns what became of each, by name. */
  async load(directory: string): Promise<Record<string, Outcome | 'failed'>> {
    const packages = readSharedPackages(directory, this.logger);
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY]);
      return await runAsPrincipal(LOADER, () => this.loadAll(packages));
    } finally {
      await runner
        .query('SELECT pg_advisory_unlock(hashtext($1))', [LOCK_KEY])
        .catch(() => undefined);
      await runner.release();
    }
  }

  private async loadAll(
    packages: SharedPackage[],
  ): Promise<Record<string, Outcome | 'failed'>> {
    const outcomes: Record<string, Outcome | 'failed'> = {};
    let pending = [
      ...packages.filter((p) => p.kind === 'template'),
      ...packages.filter((p) => p.kind === 'starter_kit'),
    ];
    const reasons = new Map<string, string>();
    while (pending.length > 0) {
      const waiting: SharedPackage[] = [];
      for (const pkg of pending) {
        try {
          const outcome = await this.loadOne(pkg);
          outcomes[pkg.name] = outcome;
          if (outcome === 'added') {
            this.logger.log(`Shared ${pkg.name}@${pkg.version} published`);
          }
        } catch (error) {
          const problem = error as Error & {
            code?: string;
            extensions?: { problems?: { path: string; message: string }[] };
          };
          const code = typeof problem.code === 'string' ? problem.code : null;
          if (code === 'DEPENDENCY_UNRESOLVED') {
            waiting.push(pkg);
            reasons.set(pkg.name, problem.message);
            continue;
          }
          outcomes[pkg.name] = 'failed';
          this.logger.error(
            `Shared ${pkg.name}@${pkg.version} (${pkg.directory}) wasn't loaded: ${code ? `${code}: ` : ''}${problem.message}${(
              problem.extensions?.problems ?? []
            )
              .map((p) => ` ${p.path}: ${p.message}`)
              .join(';')}`,
          );
        }
      }
      // Another round only while something got published this one.
      if (waiting.length === pending.length) {
        for (const pkg of waiting) {
          outcomes[pkg.name] = 'waiting';
          this.logger.error(
            `Shared ${pkg.name}@${pkg.version} left a draft: ${reasons.get(pkg.name) ?? ''}`,
          );
        }
        break;
      }
      pending = waiting;
    }
    return outcomes;
  }

  private async loadOne(pkg: SharedPackage): Promise<Outcome> {
    const item =
      (await this.catalog.findActiveByName(
        pkg.kind,
        SHARED_CATALOG,
        pkg.name,
      )) ??
      (await this.catalog.create(pkg.kind, SHARED_CATALOG, {
        name: pkg.name,
        ...(pkg.type ? { type: pkg.type } : {}),
      }));
    const found = await this.versions.list(
      pkg.kind,
      SHARED_CATALOG,
      item.id,
      { version: pkg.version },
      { limit: 1 },
    );
    const existing = found.items[0];
    let versionId: string;
    if (existing && existing.status !== 'draft') {
      const check = checkPackage(pkg.files);
      if (packageArchive(check).sha256 !== existing.package.sha256) {
        this.logger.warn(
          `Shared ${pkg.name}@${pkg.version} changed without a new version: the published one is kept. Give it a new version to publish it.`,
        );
      }
      return 'unchanged';
    }
    if (existing) {
      versionId = (
        await this.versions.update(
          pkg.kind,
          SHARED_CATALOG,
          item.id,
          existing.id,
          pkg.files,
        )
      ).id;
    } else if (item.draftVersionId) {
      // A draft of another version, left by an earlier start.
      versionId = (
        await this.versions.update(
          pkg.kind,
          SHARED_CATALOG,
          item.id,
          item.draftVersionId,
          pkg.files,
        )
      ).id;
    } else {
      versionId = (
        await this.versions.create(pkg.kind, SHARED_CATALOG, item.id, pkg.files)
      ).id;
    }
    await this.versions.publish(pkg.kind, SHARED_CATALOG, item.id, versionId);
    return 'added';
  }
}

/**
 * The directory the shared catalog is loaded from: `SHARED_CATALOG_DIR`
 * (relative to the working directory), none for `none`, else the examples
 * of the Archeion package this runs from.
 */
export function sharedCatalogDirectory(setting?: string): string | null {
  if (setting === 'none') return null;
  if (setting) return resolve(setting);
  let directory = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const manifest = join(directory, 'package.json');
    if (existsSync(manifest)) {
      try {
        const { name } = JSON.parse(readFileSync(manifest, 'utf8')) as {
          name?: string;
        };
        if (name === '@aether-os/archeion') {
          const examples = join(directory, 'examples');
          return existsSync(examples) ? examples : null;
        }
      } catch {
        // Not ours; keep looking.
      }
    }
    const parent = dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

/** Every package directory under `root` (one holding `archeion.yaml`), read as a package. */
export function readSharedPackages(
  root: string,
  logger?: Logger,
): SharedPackage[] {
  if (!existsSync(root)) {
    logger?.warn(`The shared catalog's directory ${root} doesn't exist`);
    return [];
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, entry.name))
    .filter((directory) => existsSync(join(directory, 'archeion.yaml')))
    .sort()
    .flatMap((directory) => {
      const files = readDirectory(directory);
      const check = checkPackage(files);
      if (!check.manifest || !check.name || !check.version) {
        logger?.error(
          `Shared package ${directory} isn't valid: ${check.problems
            .map((p) => `${p.path}: ${p.message}`)
            .join('; ')}`,
        );
        return [];
      }
      const manifest = check.manifest;
      return [
        {
          directory,
          kind:
            manifest.kind === 'Template'
              ? ('template' as const)
              : ('starter_kit' as const),
          name: check.name,
          version: check.version,
          ...(manifest.kind === 'Template'
            ? {
                type: manifest.spec.files
                  ? ('files' as const)
                  : ('resource' as const),
              }
            : {}),
          files,
        },
      ];
    });
}

/** A directory's files as a package: text as UTF-8, anything else as base64. */
function readDirectory(directory: string): PackageFileInput[] {
  const walk = (path: string): string[] =>
    statSync(path).isDirectory()
      ? readdirSync(path).flatMap((name) => walk(join(path, name)))
      : [path];
  return walk(directory)
    .sort()
    .map((path) => {
      const bytes = readFileSync(path);
      const name = relative(directory, path).split('\\').join('/');
      try {
        return {
          path: name,
          content: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
        };
      } catch {
        return {
          path: name,
          content: bytes.toString('base64'),
          encoding: 'base64' as const,
        };
      }
    });
}
