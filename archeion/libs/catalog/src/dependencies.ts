import semver from 'semver';

import {
  parseRef,
  type PackageProblem,
  type StarterKitManifest,
} from '@archeion/packages';

/** A published version a dependency resolved to. */
export interface ResolvedVersion {
  versionId: string;
  version: string;
  /** A starter kit's manifest, to follow its own dependencies. */
  manifest: StarterKitManifest | null;
}

/**
 * The catalog as resolving needs it: the highest published version (not
 * deprecated) of an active template or kit satisfying a range, or null.
 */
export type ResolveVersion = (
  kind: 'template' | 'starter-kit',
  name: string,
  range: string,
) => Promise<ResolvedVersion | null>;

/** The highest of these versions satisfying the range, or null. */
export function highestSatisfying(
  versions: readonly string[],
  range: string,
): string | null {
  return semver.maxSatisfying([...versions], range);
}

/** The highest of these versions, or null. */
export function highestVersion(versions: readonly string[]): string | null {
  return versions.length === 0 ? null : semver.rsort([...versions])[0];
}

const MAX_DEPTH = 20;

/**
 * Checks a starter kit's dependencies before it's published
 * (`../../docs/archeion.md`, Composition): each resolves to a published
 * version, and following the kits it reaches (the highest versions their
 * ranges allow) never comes back to it. `unresolved` and `cycles` are
 * reported apart, since they're different codes.
 */
export async function checkDependencies(
  manifest: StarterKitManifest,
  resolve: ResolveVersion,
): Promise<{ unresolved: PackageProblem[]; cycles: PackageProblem[] }> {
  const unresolved: PackageProblem[] = [];
  const cycles: PackageProblem[] = [];
  const root = manifest.metadata.name;

  for (const dependency of manifest.spec.dependencies ?? []) {
    const ref = parseRef(dependency.ref);
    if (!ref) continue; // The package check refused it already.
    const resolved = await resolve(ref.kind, ref.name, ref.range);
    if (!resolved) {
      unresolved.push({
        path: `dependencies.${dependency.key}`,
        message: `No published ${ref.kind === 'template' ? 'template' : 'starter kit'} ${ref.name} has a version in ${ref.range}.`,
      });
      continue;
    }
    if (resolved.manifest) {
      const cycle = await findCycle(
        root,
        [root, ref.name],
        resolved.manifest,
        resolve,
      );
      if (cycle) {
        cycles.push({
          path: `dependencies.${dependency.key}`,
          message: `It comes back to ${root}: ${cycle.join(' → ')}.`,
        });
      }
    }
  }
  return { unresolved, cycles };
}

async function findCycle(
  root: string,
  trail: string[],
  manifest: StarterKitManifest,
  resolve: ResolveVersion,
): Promise<string[] | null> {
  if (trail.length > MAX_DEPTH) return null;
  for (const dependency of manifest.spec.dependencies ?? []) {
    const ref = parseRef(dependency.ref);
    if (!ref || ref.kind !== 'starter-kit') continue;
    if (ref.name === root) return [...trail, root];
    if (trail.includes(ref.name)) continue; // Another kit's cycle, refused when it was published.
    const resolved = await resolve(ref.kind, ref.name, ref.range);
    if (!resolved?.manifest) continue;
    const cycle = await findCycle(
      root,
      [...trail, ref.name],
      resolved.manifest,
      resolve,
    );
    if (cycle) return cycle;
  }
  return null;
}
