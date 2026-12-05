import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ENV_MODULE } from './environment.js';

/** A package of a fake workspace (tests only). */
export interface FixturePackage {
  path: string;
  dependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  /** The body of its built `env.js`, with `z` in scope; none: not built. */
  env?: string;
  /** Its `faber.yaml`, if any. */
  descriptor?: string;
  /** Other files in it, by path (a `Dockerfile`, `policies/base/x.rego`); undefined: none. */
  files?: Record<string, string | undefined>;
}

/**
 * A small fake workspace on disk, for the CLI's tests: a
 * `pnpm-workspace.yaml`, packages, and their built environment schemas
 * (real Zod, so Faber reads them as it reads the services'). It lives under
 * Faber's `node_modules/.cache`, so `zod` resolves from it.
 */
export async function createFixture(
  packages: FixturePackage[],
): Promise<{ root: string; remove: () => Promise<void> }> {
  const cache = join(
    dirname(fileURLToPath(import.meta.url)),
    '../node_modules/.cache',
  );
  await mkdir(cache, { recursive: true });
  const root = await mkdtemp(join(cache, 'faber-fixture-'));
  await writeFile(
    join(root, 'pnpm-workspace.yaml'),
    `packages:\n${packages.map((pkg) => `  - ${pkg.path}\n`).join('')}`,
  );
  for (const pkg of packages) {
    const dir = join(root, pkg.path);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({
        name: pkg.path,
        dependencies: pkg.dependencies ?? { '@nestjs/core': '*' },
        scripts: pkg.scripts ?? {},
      }),
    );
    if (pkg.env !== undefined) {
      const file = join(dir, ENV_MODULE);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(
        file,
        `import { z } from 'zod';\nexport const zEnv = ${pkg.env};\n`,
      );
    }
    if (pkg.descriptor !== undefined) {
      await writeFile(join(dir, 'faber.yaml'), pkg.descriptor);
    }
    for (const [path, text] of Object.entries(pkg.files ?? {})) {
      if (text === undefined) continue;
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), text);
    }
  }
  return { root, remove: () => rm(root, { recursive: true, force: true }) };
}
