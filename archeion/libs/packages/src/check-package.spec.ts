import { checkPackage, packageArchive, parseRef } from './check-package.js';
import { unzipPackage } from './package-zip.js';
import {
  filesTemplate,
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
