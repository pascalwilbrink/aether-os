import type { StarterKitManifest } from '@archeion/packages';

import {
  checkDependencies,
  highestSatisfying,
  highestVersion,
  type ResolveVersion,
} from './dependencies.js';

const kit = (name: string, refs: string[]): StarterKitManifest => ({
  apiVersion: 'archeion.aether-os.dev/v1',
  kind: 'StarterKit',
  metadata: { name, version: '1.0.0' },
  spec: {
    parameters: { schema: 'schema.json' },
    dependencies: refs.map((ref, index) => ({ key: `d${index}`, ref })),
  },
});

/** A catalog: published versions by `kind:name`, and kits' manifests. */
function catalog(
  versions: Record<string, string[]>,
  kits: Record<string, StarterKitManifest> = {},
): ResolveVersion {
  return (kind, name, range) => {
    const version = highestSatisfying(versions[`${kind}:${name}`] ?? [], range);
    return Promise.resolve(
      version
        ? {
            versionId: `${name}@${version}`,
            version,
            manifest: kind === 'starter-kit' ? (kits[name] ?? null) : null,
          }
        : null,
    );
  };
}

describe('dependencies', () => {
  it('picks the highest version, ranges included', () => {
    expect(highestVersion(['1.2.0', '1.10.0', '1.9.9'])).toBe('1.10.0');
    expect(highestVersion([])).toBeNull();
    expect(highestSatisfying(['1.0.0', '1.4.0', '2.0.0'], '^1.0.0')).toBe(
      '1.4.0',
    );
    expect(highestSatisfying(['2.0.0-rc.1'], '^2.0.0')).toBeNull();
  });

  it('reports dependencies with no published version', async () => {
    const result = await checkDependencies(
      kit('app', ['template:project@^1.0.0', 'template:team@^2.0.0']),
      catalog({ 'template:project': ['1.2.0'], 'template:team': ['1.0.0'] }),
    );
    expect(result.unresolved).toEqual([
      {
        path: 'dependencies.d1',
        message: 'No published template team has a version in ^2.0.0.',
      },
    ]);
    expect(result.cycles).toEqual([]);
  });

  it('finds a cycle through other kits', async () => {
    const result = await checkDependencies(
      kit('app', ['starter-kit:base@^1.0.0']),
      catalog(
        { 'starter-kit:base': ['1.0.0'], 'starter-kit:middle': ['1.0.0'] },
        {
          base: kit('base', ['starter-kit:middle@^1.0.0']),
          middle: kit('middle', ['starter-kit:app@^1.0.0']),
        },
      ),
    );
    expect(result.cycles).toEqual([
      {
        path: 'dependencies.d0',
        message: 'It comes back to app: app → base → middle → app.',
      },
    ]);
  });

  it('accepts a diamond', async () => {
    const result = await checkDependencies(
      kit('app', ['starter-kit:a@^1.0.0', 'starter-kit:b@^1.0.0']),
      catalog(
        {
          'starter-kit:a': ['1.0.0'],
          'starter-kit:b': ['1.0.0'],
          'starter-kit:c': ['1.0.0'],
        },
        {
          a: kit('a', ['starter-kit:c@^1.0.0']),
          b: kit('b', ['starter-kit:c@^1.0.0']),
          c: kit('c', ['template:project@^1.0.0']),
        },
      ),
    );
    expect(result).toEqual({ unresolved: [], cycles: [] });
  });
});
