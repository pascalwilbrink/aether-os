// The packages whose environment the root .env fills, and where their
// schemas are (scripts/env/README.md).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Where a NestJS service's schema lives, beside its zEnv (env.ts). */
export const NEST_SCHEMA = 'libs/core/src/config/env.schema.json';
/** Krepis's variables that every NestJS service reads outside its zEnv. */
export const KREPIS_RUNTIME_SCHEMA = 'krepis/src/config/runtime-env.schema.json';
/** Packages without a Zod schema (Next.js apps, Python) keep a hand-written one here. */
export const OWN_SCHEMA = 'config/env.schema.json';

/**
 * Every package with an environment schema: NestJS services (a directory
 * with libs/core/src/config/env.ts) and packages with config/env.schema.json
 * (ui/iris, ui/atlas, echo). Its prefix in the root .env is its directory's
 * name in capitals (`ui/iris` → `IRIS`), as in the all-in-one image
 * (`KAIROS__PISTIS_CLIENT_SECRET`).
 */
export function findPackages(root) {
  const packages = [];
  const candidates = [
    ...readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name),
    ...(existsSync(join(root, 'ui'))
      ? readdirSync(join(root, 'ui'), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => `ui/${entry.name}`)
      : []),
  ];
  for (const dir of candidates.sort()) {
    const nest = existsSync(join(root, dir, 'libs/core/src/config/env.ts'));
    const own = existsSync(join(root, dir, OWN_SCHEMA));
    if (!nest && !own) continue;
    packages.push({
      dir,
      prefix: prefixOf(dir),
      kind: nest ? 'nest' : 'own',
      schemaPath: join(dir, nest ? NEST_SCHEMA : OWN_SCHEMA),
    });
  }
  return packages;
}

export function prefixOf(dir) {
  return dir
    .split('/')
    .at(-1)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '_');
}

export function readSchema(root, pkg) {
  return JSON.parse(readFileSync(join(root, pkg.schemaPath), 'utf8'));
}
