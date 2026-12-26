import { checkPackage, packageArchive, parseRef } from './check-package.js';
import { unzipPackage } from './package-zip.js';
import {
  agentTemplate,
  entitiesTemplate,
  filesTemplate,
  kitWithFiles,
  kitWithSetup,
  resourceTemplate,
  starterKit,
  withFile,
} from './testing/packages.js';

const MANIFEST = 'archeion.yaml';
const paths = (files: { path: string }[]) => files.map((p) => p.path);
const messages = (check: ReturnType<typeof checkPackage>) =>
  check.problems.map((p) => `${p.path}: ${p.message}`);

describe('checkPackage', () => {
  it('reads a files template, with each file’s role', () => {
    const check = checkPackage(filesTemplate());
    expect(check.problems).toEqual([]);
    expect(check).toMatchObject({
      kind: 'Template',
      name: 'laravel-feature',
      version: '1.0.0',
    });
    expect(
      Object.fromEntries(check.files.map((file) => [file.path, file.role])),
    ).toEqual({
      'README.md': 'document',
      'archeion.yaml': 'manifest',
      'assets/logo.svg': 'asset',
      'partials/header.hbs': 'partial',
      'schema.json': 'schema',
      'templates/.gitignore': 'template',
      'templates/app/Http/Controllers/{{name}}Controller.php.hbs': 'template',
    });
    expect(check.parametersSchema).toMatchObject({ type: 'object' });
    expect(check.manifest?.spec).toMatchObject({
      files: { conflicts: 'refuse' },
    });
  });

  it('reads a resource template and a starter kit', () => {
    expect(checkPackage(resourceTemplate()).problems).toEqual([]);
    const kit = checkPackage(starterKit());
    expect(kit.problems).toEqual([]);
    expect(kit.kind).toBe('StarterKit');
  });

  it('zips the same package to the same bytes, whatever the order', () => {
    const files = filesTemplate();
    const a = packageArchive(checkPackage(files));
    const b = packageArchive(checkPackage([...files].reverse()));
    expect(a.sha256).toBe(b.sha256);
    expect([...unzipPackage(a.zip).keys()]).toEqual(paths(files).sort());
  });

  it('needs a manifest', () => {
    const check = checkPackage(
      filesTemplate().filter((file) => file.path !== MANIFEST),
    );
    expect(messages(check)).toEqual([
      `${MANIFEST}: Every package has an ${MANIFEST} at its root.`,
    ]);
    expect(check.manifest).toBeNull();
  });

  it('reports unknown fields and invalid ones, every one', () => {
    const files = filesTemplate();
    const manifest = files.find((f) => f.path === MANIFEST)!.content;
    const check = checkPackage(
      withFile(
        files,
        MANIFEST,
        manifest
          .replace('  version: 1.0.0', '  version: one\n  colour: blue')
          .replace(
            '    source: templates/',
            '    source: templates/\n    sorce: x',
          ),
      ),
    );
    expect(check.problems.map((p) => p.path)).toEqual([
      `${MANIFEST}#metadata.version`,
    ]);
    const typo = checkPackage(
      withFile(
        files,
        MANIFEST,
        manifest.replace(
          '  category: laravel',
          '  category: laravel\n  colour: blue',
        ),
      ),
    );
    expect(messages(typo)).toEqual([
      `${MANIFEST}#metadata.colour: Not a field of the manifest.`,
    ]);
  });

  it('refuses a wrong apiVersion and kind', () => {
    const manifest = filesTemplate()[0].content;
    expect(
      checkPackage(
        withFile(
          filesTemplate(),
          MANIFEST,
          manifest.replace('kind: Template', 'kind: Thing'),
        ),
      ).problems.map((p) => p.path),
    ).toEqual([`${MANIFEST}#kind`]);
    expect(
      checkPackage(
        withFile(filesTemplate(), MANIFEST, manifest.replace('/v1', '/v2')),
      ).problems.map((p) => p.path),
    ).toContain(`${MANIFEST}#apiVersion`);
  });

  it('refuses unsafe paths, duplicates and invalid base64', () => {
    const check = checkPackage([
      ...filesTemplate(),
      { path: '../escape', content: 'x', encoding: 'utf8' },
      { path: '/etc/passwd', content: 'x', encoding: 'utf8' },
      { path: 'README.md', content: 'again', encoding: 'utf8' },
      { path: 'assets/bin', content: '***', encoding: 'base64' },
    ]);
    expect(check.problems.map((p) => p.path)).toEqual(
      expect.arrayContaining([
        '../escape',
        '/etc/passwd',
        'README.md',
        'assets/bin',
      ]),
    );
  });

  it('refuses files outside the manifest’s directories and hidden ones outside templates and assets', () => {
    const check = checkPackage([
      ...filesTemplate(),
      { path: 'notes.txt', content: 'x', encoding: 'utf8' },
      { path: '.env', content: 'SECRET=1', encoding: 'utf8' },
    ]);
    expect(check.problems.map((p) => p.path)).toEqual(['notes.txt', '.env']);
  });

  it('checks the parameter schema', () => {
    const notObject = checkPackage(
      withFile(filesTemplate(), 'schema.json', '{"type": "string"}'),
    );
    expect(messages(notObject)).toEqual([
      'schema.json: The parameter schema describes an object (`"type": "object"`).',
    ]);
    const secret = checkPackage(
      withFile(
        filesTemplate(),
        'schema.json',
        JSON.stringify({
          type: 'object',
          properties: { token: { type: 'string', writeOnly: true } },
        }),
      ),
    );
    expect(messages(secret)[0]).toContain('/properties/token is writeOnly');
    const invalid = checkPackage(
      withFile(
        filesTemplate(),
        'schema.json',
        JSON.stringify({ type: 'object', properties: { a: { type: 'nope' } } }),
      ),
    );
    expect(messages(invalid)[0]).toContain('Not a JSON Schema (2020-12)');
  });

  it('refuses a template with both or neither of files and resource', () => {
    const manifest = resourceTemplate()[0].content.replace(
      '  resource:',
      '  files:\n    source: request.json.hbs/\n  resource:',
    );
    const both = checkPackage(withFile(resourceTemplate(), MANIFEST, manifest));
    expect(both.problems.map((p) => p.message)).toContain(
      'A template renders files (spec.files) or a resource (spec.resource): exactly one.',
    );
  });

  it('refuses a resource Archeion doesn’t provision yet', () => {
    const manifest = resourceTemplate()[0].content.replace(
      'type: project',
      'type: budget',
    );
    expect(
      messages(
        checkPackage(withFile(resourceTemplate(), MANIFEST, manifest)),
      )[0],
    ).toContain("polis / budget isn't a resource Archeion provisions yet");
  });

  it('refuses a format it can’t read', () => {
    const manifest = filesTemplate()[0].content.replace("'^1.0.0'", "'^2.0.0'");
    expect(
      messages(checkPackage(withFile(filesTemplate(), MANIFEST, manifest))),
    ).toEqual([
      `${MANIFEST}#spec.requires.archeion: Written for package format ^2.0.0; this Archeion reads 1.0.0.`,
    ]);
  });

  it('checks a kit’s dependencies: refs, keys, itself, inherited parameters', () => {
    const check = checkPackage(
      starterKit('laravel-app', '1.0.0', [
        'template:project',
        'starter-kit:laravel-app@^1',
      ]),
    );
    expect(messages(check)).toEqual([
      "dependencies.part-1: template:project isn't a reference (template:<name>@<range> or starter-kit:<name>@<range>).",
      'dependencies.part-2: A starter kit can’t depend on itself.',
    ]);
    const manifest = starterKit()[0].content.replace(
      'inherit: [name]',
      'inherit: [name, colour]',
    );
    expect(
      messages(checkPackage(withFile(starterKit(), MANIFEST, manifest))),
    ).toEqual([
      'dependencies.part-1: colour is inherited, but the kit has no such parameter.',
    ]);
  });

  it('keeps a kit to its manifest, schema and documents', () => {
    const check = checkPackage([
      ...starterKit(),
      { path: 'templates/x.hbs', content: 'x', encoding: 'utf8' },
    ]);
    expect(check.problems.map((p) => p.path)).toEqual(['templates/x.hbs']);
  });
});

describe('parseRef', () => {
  it('reads file entries pointing into the root schema', () => {
    const check = checkPackage(entitiesTemplate());
    expect(check.problems).toEqual([]);
    expect(check.manifest?.spec.files?.entries).toHaveLength(3);
  });

  it('checks every entry’s pointers against the root schema', () => {
    const check = checkPackage(
      entitiesTemplate('laravel-entities', '1.0.0', [
        '      - source: "app/{{pascal name}}Controller.php.hbs"',
        '        each: /appName',
        '        context: /features',
        '      - source: "tests/{{pascal name}}Test.php.hbs"',
        '        each: /entities',
        '        when: /entities',
        '        schema: { $ref: "schema.json#/properties/entities" }',
        '      - source: config/features.php.hbs',
        '        context: /nowhere',
        '      - source: config/missing.php.hbs',
        '      - source: config/features.php.hbs',
        '        schema: { $ref: "other.json#/properties/features" }',
      ]),
    );
    const at = (index: number) => `${MANIFEST}#spec.files.entries.${index}`;
    expect(messages(check)).toEqual([
      `${at(0)}: each or context, not both.`,
      `${at(0)}: each: /appName must be a list in the parameter schema (\`"type": "array"\`).`,
      `${at(1)}: when: /entities must be a boolean in the parameter schema (\`"type": "boolean"\`).`,
      `${at(1)}: schema: the file sees schema.json#/$defs/entity, not schema.json#/properties/entities.`,
      `${at(2)}: context: /nowhere isn't in the parameter schema.`,
      `${at(3)}: templates/config/missing.php.hbs isn't in the package.`,
      `${at(4)}: config/features.php.hbs has two entries.`,
      `${at(4)}: schema: only a $ref into the package's own schema (schema.json#…).`,
    ]);
  });

  it('refuses a file to render over 1 MiB', () => {
    const check = checkPackage(
      withFile(
        filesTemplate(),
        'templates/big.txt.hbs',
        'x'.repeat(1024 * 1024 + 1),
      ),
    );
    expect(messages(check)).toEqual([
      'templates/big.txt.hbs: A file rendered is at most 1048576 bytes (1 MiB); this one is 1048577.',
    ]);
  });

  it('lets a starter kit have files of its own, and needs files or dependencies', () => {
    expect(checkPackage(kitWithFiles()).problems).toEqual([]);
    const bare = kitWithFiles()[0].content.replace(
      '  files:\n    source: templates/\n',
      '',
    );
    expect(
      messages(
        checkPackage([
          { path: MANIFEST, content: bare },
          ...kitWithFiles().slice(1, 2),
        ]),
      ),
    ).toEqual([
      `${MANIFEST}#spec: A starter kit has dependencies, files of its own (spec.files), or both.`,
    ]);
  });

  it('checks a dependency’s when against the kit’s schema', () => {
    const check = checkPackage(
      kitWithFiles('slides', '1.0.0', [
        '    - key: deck',
        "      ref: 'template:deck@^1'",
        '      when: /theme',
        '    - key: other',
        "      ref: 'template:other@^1'",
        '      when: /nope',
      ]),
    );
    expect(messages(check)).toEqual([
      'dependencies.deck: when: /theme must be a boolean in the parameter schema (`"type": "boolean"`).',
      "dependencies.other: when: /nope isn't in the parameter schema.",
    ]);
  });

  it('reads template and starter-kit refs with ranges', () => {
    expect(parseRef('template:project@^1.2.0')).toEqual({
      kind: 'template',
      name: 'project',
      range: '^1.2.0',
    });
    expect(parseRef('starter-kit:app@1.x')).toMatchObject({
      kind: 'starter-kit',
    });
    expect(parseRef('template:project@not a range')).toBeNull();
    expect(parseRef('agent:x@1')).toBeNull();
  });
});

describe('checkPackage: setup tasks', () => {
  it('accepts a kit’s setup naming one of its dependencies, and an agent request with a version', () => {
    expect(checkPackage(kitWithSetup()).problems).toEqual([]);
    expect(checkPackage(agentTemplate()).problems).toEqual([]);
  });

  it('refuses an agent that isn’t a dependency, and a setup on a resource template', () => {
    const kit = kitWithSetup().map((file) =>
      file.path === 'archeion.yaml'
        ? {
            ...file,
            content: file.content.replace('agent: builder', 'agent: lead'),
          }
        : file,
    );
    expect(checkPackage(kit).problems).toEqual([
      {
        path: 'archeion.yaml#spec.setup.agent',
        message: "lead isn't one of the kit's dependencies.",
      },
    ]);
    const resource = agentTemplate().map((file) =>
      file.path === 'archeion.yaml'
        ? {
            ...file,
            content: `${file.content}  setup:\n    title: x\n    instructions: y\n`,
          }
        : file,
    );
    expect(checkPackage(resource).problems.map((p) => p.path)).toEqual([
      'archeion.yaml#spec.setup',
    ]);
  });
});
