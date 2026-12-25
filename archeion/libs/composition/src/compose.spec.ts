import {
  checkPackage,
  packageArchive,
  type PackageCheck,
} from '@archeion/packages';
import { entitiesTemplate } from '@archeion/packages/testing/packages.js';
import { Renderer } from '@archeion/rendering';

import {
  compose,
  CompositionError,
  type CatalogVersion,
  type CompositionCatalog,
  type ItemKind,
} from './compose.js';

const schema = (properties: Record<string, unknown>, required: string[] = []) =>
  JSON.stringify({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  });

function pkg(files: Record<string, string>): PackageCheck {
  const check = checkPackage(
    Object.entries(files).map(([path, content]) => ({ path, content })),
  );
  if (check.problems.length > 0) {
    throw new Error(JSON.stringify(check.problems));
  }
  return check;
}

function template(
  name: string,
  version: string,
  spec: string[],
  files: Record<string, string>,
  props: Record<string, unknown>,
  required: string[] = [],
) {
  return pkg({
    'archeion.yaml': [
      'apiVersion: archeion.aether-os.dev/v1',
      'kind: Template',
      'metadata:',
      `  name: ${name}`,
      `  version: ${version}`,
      'spec:',
      '  parameters:',
      '    schema: schema.json',
      ...spec,
      '',
    ].join('\n'),
    'schema.json': schema(props, required),
    ...files,
  });
}

function kit(
  name: string,
  version: string,
  dependencies: string[],
  props: Record<string, unknown>,
  extra: string[] = [],
  files: Record<string, string> = {},
) {
  return pkg({
    'archeion.yaml': [
      'apiVersion: archeion.aether-os.dev/v1',
      'kind: StarterKit',
      'metadata:',
      `  name: ${name}`,
      `  version: ${version}`,
      'spec:',
      '  parameters:',
      '    schema: schema.json',
      ...extra,
      '  dependencies:',
      ...dependencies,
      '',
    ].join('\n'),
    'schema.json': schema(props),
    ...files,
  });
}

const resource = (service: string, type: string) => [
  '  resource:',
  `    service: ${service}`,
  `    type: ${type}`,
  `    key: ${type}`,
  '    request: request.yaml.hbs',
];

const department = (version = '1.0.0') =>
  template(
    'department',
    version,
    resource('polis', 'department'),
    {
      'request.yaml.hbs':
        'name: {{name}}\nslug: {{kebab name}}\ndescription: ""\n',
    },
    { name: { type: 'string' } },
    ['name'],
  );

const project = (version = '1.0.0') =>
  template(
    'project',
    version,
    resource('polis', 'project'),
    {
      'request.yaml.hbs':
        'name: {{name}}\nslug: {{kebab name}}\ndescription: {{json description}}\ndepartmentId: {{ref "dept" "id"}}\n',
    },
    {
      name: { type: 'string' },
      description: { type: 'string', default: 'A project' },
    },
    ['name'],
  );

/** A catalog in memory: packages by kind, name and version. */
class MemoryCatalog implements CompositionCatalog {
  private readonly entries: { version: CatalogVersion; check: PackageCheck }[] =
    [];
  private next = 1;

  add(
    check: PackageCheck,
    status: CatalogVersion['status'] = 'published',
  ): CatalogVersion {
    const version: CatalogVersion = {
      versionId: `00000000-0000-4000-8000-${String(this.next++).padStart(12, '0')}`,
      kind: check.kind === 'StarterKit' ? 'starter-kit' : 'template',
      name: check.name as string,
      version: check.version as string,
      status,
      sha256: packageArchive(check).sha256,
    };
    this.entries.push({ version, check });
    return version;
  }

  versions(kind: ItemKind, name: string): Promise<CatalogVersion[]> {
    return Promise.resolve(
      this.entries
        .filter(
          (e) =>
            e.version.kind === kind &&
            e.version.name === name &&
            e.version.status !== 'draft',
        )
        .map((e) => e.version),
    );
  }

  load(version: CatalogVersion): Promise<PackageCheck> {
    return Promise.resolve(
      this.entries.find((e) => e.version.versionId === version.versionId)!
        .check,
    );
  }
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('compose', () => {
  let renderer: Renderer;
  let catalog: MemoryCatalog;
  beforeEach(() => {
    renderer = new Renderer();
    catalog = new MemoryCatalog();
  });
  afterEach(() => renderer.close());

  const failure = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      if (error instanceof CompositionError)
        return { code: error.code, problems: error.problems };
      throw error;
    }
    throw new Error('It composed.');
  };

  it('renders a files template with entries: each, context, when, assets, paths', async () => {
    const root = catalog.add(checkPackage(entitiesTemplate()));
    const result = await compose(catalog, renderer, root, {
      appName: 'Shop',
      entities: [{ name: 'order line' }, { name: 'invoice' }],
      features: { cache: true },
    });
    expect(
      Object.fromEntries(result.files.map((f) => [f.path, text(f.bytes)])),
    ).toEqual({
      'README.md': '# Shop\n- order line\n- invoice\n',
      'app/OrderLineController.php':
        '<?php\n// Shop\nclass OrderLineController {} // 0 of Shop\n',
      'app/InvoiceController.php':
        '<?php\n// Shop\nclass InvoiceController {} // 1 of Shop\n',
      'tests/OrderLineTest.php': '<?php // test order-line\n',
      'tests/InvoiceTest.php': '<?php // test invoice\n',
      'config/features.php': "<?php return ['cache' => true];\n",
      'public/favicon.ico': 'not really an icon',
    });
    expect(result.files.find((f) => f.path === 'README.md')?.conflicts).toBe(
      'skip',
    );
    expect(
      result.files.find((f) => f.path === 'config/features.php')?.conflicts,
    ).toBe('refuse');
    expect(result.nodes).toEqual([
      expect.objectContaining({
        key: '',
        parentKey: null,
        kind: 'template',
        name: 'laravel-entities',
        parameters: expect.objectContaining({ withTests: true }),
      }),
    ]);

    const without = await compose(catalog, renderer, root, {
      appName: 'Shop',
      withTests: false,
    });
    expect(without.files.map((f) => f.path)).toEqual([
      'README.md',
      'config/features.php',
      'public/favicon.ico',
    ]);
    // The same inputs, the same output.
    const again = await compose(catalog, renderer, root, {
      appName: 'Shop',
      withTests: false,
    });
    expect(again.inputsSha256).toBe(without.inputsSha256);
    expect(again.outputSha256).toBe(without.outputSha256);
    expect(again.inputsSha256).not.toBe(result.inputsSha256);
  });

  it('composes a kit: versions resolved, parameters merged, files under paths, steps in order', async () => {
    catalog.add(department('1.0.0'));
    catalog.add(department('1.1.0'));
    catalog.add(department('2.0.0'));
    catalog.add(project('1.0.0'));
    catalog.add(checkPackage(entitiesTemplate()));
    const root = catalog.add(
      kit(
        'shop',
        '1.0.0',
        [
          '    - key: app',
          "      ref: 'template:laravel-entities@^1'",
          '      path: app/',
          '      when: /withApp',
          '      with:',
          '        appName: "{{pascal name}} app"',
          '        entities: "{{entities}}"',
          '    - key: proj',
          "      ref: 'template:project@^1'",
          '      inherit: [name]',
          '    - key: dept',
          "      ref: 'template:department@^1'",
          '      with:',
          '        name: "{{name}} department"',
        ],
        {
          name: { type: 'string' },
          withApp: { type: 'boolean', default: true },
          entities: {
            type: 'array',
            items: { type: 'object' },
            default: [{ name: 'order' }],
          },
        },
        ['  files:', '    source: templates/'],
        { 'templates/KIT.md.hbs': '{{name}}' },
      ),
    );
    const result = await compose(catalog, renderer, root, { name: 'shop' });
    expect(result.nodes.map((n) => [n.key, n.name, n.version])).toEqual([
      ['', 'shop', '1.0.0'],
      ['app', 'laravel-entities', '1.0.0'],
      ['proj', 'project', '1.0.0'],
      ['dept', 'department', '1.1.0'],
    ]);
    expect(result.nodes[1].parameters).toEqual({
      appName: 'Shop app',
      entities: [{ name: 'order' }],
      withTests: true,
      features: { cache: false },
    });
    expect(result.files.map((f) => [f.path, f.origin])).toEqual([
      ['KIT.md', ''],
      ['app/README.md', 'app'],
      ['app/app/OrderController.php', 'app'],
      ['app/config/features.php', 'app'],
      ['app/public/favicon.ico', 'app'],
      ['app/tests/OrderTest.php', 'app'],
    ]);
    expect(result.resources).toEqual([
      {
        key: 'dept',
        origin: 'dept',
        service: 'polis',
        type: 'department',
        request: {
          name: 'shop department',
          slug: 'shop-department',
          description: '',
        },
        dependsOn: [],
      },
      {
        key: 'proj',
        origin: 'proj',
        service: 'polis',
        type: 'project',
        request: {
          name: 'shop',
          slug: 'shop',
          description: 'A project',
          departmentId: '$ref:steps.dept.id',
        },
        dependsOn: ['dept'],
      },
    ]);

    const noApp = await compose(catalog, renderer, root, {
      name: 'shop',
      withApp: false,
    });
    expect(noApp.nodes.map((n) => n.key)).toEqual(['', 'proj', 'dept']);
  });

  it('refuses parameters that don’t match, with the path through the kit', async () => {
    catalog.add(department());
    const root = catalog.add(
      kit(
        'kk',
        '1.0.0',
        [
          '    - key: dept',
          "      ref: 'template:department@^1'",
          '      with:',
          '        name: "{{count}}"',
          '        extra: 1',
        ],
        {
          count: { type: 'integer', default: 3 },
        },
      ),
    );
    expect(
      await failure(compose(catalog, renderer, root, { nope: true })),
    ).toEqual({
      code: 'PARAMETERS_INVALID',
      problems: [{ path: '/nope', message: "/nope isn't a parameter." }],
    });
    expect(await failure(compose(catalog, renderer, root, {}))).toEqual({
      code: 'PARAMETERS_INVALID',
      problems: [
        { path: 'dept:/extra', message: "/extra isn't a parameter." },
        { path: 'dept:/name', message: '/name must be string.' },
      ],
    });
  });

  it('refuses unresolved dependencies and conflicting ranges', async () => {
    catalog.add(department('1.0.0'));
    catalog.add(department('2.0.0'));
    const missing = catalog.add(
      kit(
        'aa',
        '1.0.0',
        [
          '    - key: x',
          "      ref: 'template:nowhere@^1'",
          '    - key: y',
          "      ref: 'template:department@^3'",
        ],
        {},
      ),
    );
    expect(await failure(compose(catalog, renderer, missing, {}))).toEqual({
      code: 'DEPENDENCY_UNRESOLVED',
      problems: [
        { path: 'x', message: "There's no published template nowhere." },
        {
          path: 'y',
          message: 'No published version of template department satisfies ^3.',
        },
      ],
    });
    const conflict = catalog.add(
      kit(
        'bb',
        '1.0.0',
        [
          '    - key: x',
          "      ref: 'template:department@^1'",
          '      with: { name: x }',
          '    - key: y',
          "      ref: 'template:department@^2'",
          '      with: { name: y }',
        ],
        {},
      ),
    );
    expect(await failure(compose(catalog, renderer, conflict, {}))).toEqual({
      code: 'VERSION_CONFLICT',
      problems: [
        {
          path: 'x, y',
          message:
            'No one version of template department satisfies ^1 (x) and ^2 (y).',
        },
      ],
    });
  });

  it('only takes a deprecated version when it’s named exactly, and never a draft', async () => {
    catalog.add(department('1.0.0'), 'deprecated');
    catalog.add(department('1.1.0'), 'draft');
    const loose = catalog.add(
      kit(
        'cc',
        '1.0.0',
        [
          '    - key: d',
          "      ref: 'template:department@^1'",
          '      with: { name: dept }',
        ],
        {},
      ),
    );
    expect((await failure(compose(catalog, renderer, loose, {}))).code).toBe(
      'DEPENDENCY_UNRESOLVED',
    );
    const exact = catalog.add(
      kit(
        'ee',
        '1.0.0',
        [
          '    - key: d',
          "      ref: 'template:department@1.0.0'",
          '      with: { name: dept }',
        ],
        {},
      ),
    );
    const result = await compose(catalog, renderer, exact, {});
    expect(result.nodes[1]).toMatchObject({
      version: '1.0.0',
      status: 'deprecated',
    });
  });

  it('refuses cycles, files written twice, references to steps it doesn’t make, and failed templates', async () => {
    catalog.add(
      kit(
        'loop',
        '1.0.0',
        ['    - key: again', "      ref: 'starter-kit:outer@^1'"],
        {},
      ),
    );
    const outer = catalog.add(
      kit(
        'outer',
        '1.0.0',
        ['    - key: inner', "      ref: 'starter-kit:loop@^1'"],
        {},
      ),
    );
    expect(await failure(compose(catalog, renderer, outer, {}))).toEqual({
      code: 'DEPENDENCY_CYCLE',
      problems: [
        {
          path: 'inner.again',
          message: 'starter-kit:outer → starter-kit:loop → starter-kit:outer.',
        },
      ],
    });

    catalog.add(checkPackage(entitiesTemplate()));
    const twice = catalog.add(
      kit(
        'twice',
        '1.0.0',
        [
          '    - key: a',
          "      ref: 'template:laravel-entities@^1'",
          '      with: { appName: a }',
          '    - key: b',
          "      ref: 'template:laravel-entities@^1'",
          '      with: { appName: b, withTests: false }',
        ],
        {},
      ),
    );
    const conflict = await failure(compose(catalog, renderer, twice, {}));
    expect(conflict.code).toBe('RESOURCE_CONFLICT');
    expect(conflict.problems).toContainEqual({
      path: 'README.md',
      message: 'Written by a and by b.',
    });

    catalog.add(project());
    const dangling = catalog.add(
      kit(
        'dangling',
        '1.0.0',
        [
          '    - key: p',
          "      ref: 'template:project@^1'",
          '      with: { name: proj }',
        ],
        {},
      ),
    );
    expect(await failure(compose(catalog, renderer, dangling, {}))).toEqual({
      code: 'RENDER_FAILED',
      problems: [
        {
          path: 'p',
          message:
            "$ref:steps.dept.id names a step the composition doesn't make.",
        },
      ],
    });

    const broken = catalog.add(
      template(
        'broken',
        '1.0.0',
        ['  files:', '    source: templates/'],
        { 'templates/{{nope}}.txt.hbs': '{{missing}}' },
        {},
      ),
      'draft',
    );
    const failed = await failure(compose(catalog, renderer, broken, {}));
    expect(failed.code).toBe('RENDER_FAILED');
    expect(failed.problems).toEqual([
      {
        path: 'templates/{{nope}}.txt.hbs',
        message: expect.stringContaining('Its path: "nope" not defined'),
      },
      {
        path: 'templates/{{nope}}.txt.hbs',
        message: expect.stringContaining('"missing" not defined'),
      },
    ]);
  });

  it('checks a resource against its owner’s request', async () => {
    const bad = catalog.add(
      template(
        'bad-team',
        '1.0.0',
        resource('polis', 'team'),
        { 'request.yaml.hbs': 'name: ""\nslug: Not A Slug\n' },
        {},
      ),
    );
    const failed = await failure(compose(catalog, renderer, bad, {}));
    expect(failed.code).toBe('RENDER_FAILED');
    expect(failed.problems.map((p) => p.path)).toEqual([
      'request.yaml.hbs#/name',
      'request.yaml.hbs#/slug',
    ]);
    const team = catalog.add(
      template(
        'team',
        '1.0.0',
        resource('polis', 'team'),
        { 'request.yaml.hbs': 'name: Core\nslug: core\n' },
        {},
      ),
    );
    const result = await compose(catalog, renderer, team, {});
    expect(result.resources).toEqual([
      {
        key: 'team',
        origin: '',
        service: 'polis',
        type: 'team',
        request: { name: 'Core', slug: 'core' },
        dependsOn: [],
      },
    ]);
  });
});
