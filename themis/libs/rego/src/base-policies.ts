import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where the platform's base policies are (`themis/policies/base`): the first
 * `policies/base` above this file, in the source tree and in the image
 * alike (`/app/policies/base`, beside `/app/dist`).
 */
export function findBasePolicies(
  from = fileURLToPath(import.meta.url),
): string {
  let directory = dirname(from);
  for (;;) {
    const candidate = join(directory, 'policies', 'base');
    if (existsSync(join(candidate, 'aether'))) {
      return candidate;
    }
    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error(`No policies/base above ${from}`);
    }
    directory = parent;
  }
}
