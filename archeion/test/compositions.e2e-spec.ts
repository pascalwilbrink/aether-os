import { execFile } from 'node:child_process';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { unzipPackage } from '@archeion/packages';

import {
  entitiesTemplate,
  resourceTemplate,
} from '../libs/packages/src/testing/packages.js';
import { asMember, asPlatform, createApp, type Client } from './app.js';
import type { FakePackageStore } from './fake-package-store.js';
import { tokens } from './tokens.js';

/** A kit with files of its own, a project (inheriting `name`) and the entities template under `app/`. */
const shopKit = (version = '1.0.0', appRange = '^1') => [
  {
    path: 'archeion.yaml',
    content: [
      'apiVersion: archeion.aether-os.dev/v1',
      'kind: StarterKit',
      'metadata:',
      '  name: shop',
      `  version: ${version}`,
      'spec:',
      '  parameters:',
      '    schema: schema.json',
      '  files:',
      '    source: templates/',
      '  dependencies:',
      '    - key: project',
      "      ref: 'template:project@^1'",
      '      inherit: [name]',
      '    - key: app',
      `      ref: 'template:laravel-entities@${appRange}'`,
      '      path: app/',
      '      when: /withApp',
      '      with:',
      '        appName: "{{pascal name}}"',
      '        entities: "{{entities}}"',
      '',
    ].join('\n'),
  },
  {
    path: 'schema.json',
    content: JSON.stringify({
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 3 },
        withApp: { type: 'boolean', default: true },
        entities: {
          type: 'array',
          items: { type: 'object' },
          default: [{ name: 'order' }],
        },
      },
      required: ['name'],
      additionalProperties: false,
    }),
  },
  { path: 'templates/README.md.hbs', content: '# {{name}}\n' },
  { path: 'templates/logo.png', content: 'iVBORw0KGgo=', encoding: 'base64' },
];

describe('Compositions and renders (e2e)', () => {
  let app: INestApplication<App>;
  let store: FakePackageStore;
  let organizationId: string;
  let admin: Client;
  let member: Client;
  let viewer: Client;

  const base = () => `/v1/organizations/${organizationId}`;

  beforeEach(async () => {
    ({ app, store } = await createApp());
    organizationId = uuidv7();
    admin = await asMember(app, organizationId, ['admin']);
    member = await asMember(app, organizationId, ['member']);
    viewer = await asMember(app, organizationId, ['viewer']);
  });

  afterEach(async () => {
    await app.close();
  });

  /** Creates the item and a version; publishes it unless asked not to. */
  const version = async (
    kind: 'templates' | 'starter-kits',
    name: string,
    files: { path: string; content: string; encoding?: string }[],
    publish = true,
    type?: 'files' | 'resource',
  ) => {
    const item = (
      await member
        .post(`${base()}/${kind}`)
        .send(kind === 'templates' ? { name, type } : { name })
        .expect(201)
    ).body as { id: string };
    const created = (
      await member
        .post(`${base()}/${kind}/${item.id}/versions`)
        .send({ files })
        .expect(201)
    ).body as { id: string; package: { sha256: string } };
    if (publish) {
      await admin
        .post(`${base()}/${kind}/${item.id}/versions/${created.id}/publish`)
        .expect(200);
    }
    return {
      itemId: item.id,
      versionId: created.id,
      sha256: created.package.sha256,
    };
  };

  const catalog = async () => {
    const project = await version(
      'templates',
      'project',
      resourceTemplate(),
      true,
      'resource',
    );
    const entities = await version(
      'templates',
      'laravel-entities',
      entitiesTemplate(),
      true,
      'files',
    );
    const kit = await version('starter-kits', 'shop', shopKit(), false);
    return { project, entities, kit };
  };

  it('composes a draft kit: every version, merged parameters, resources and files without contents', async () => {
    const { project, entities, kit } = await catalog();
    // Every role reads: viewers compose too.
    const response = await viewer
      .post(`${base()}/compositions`)
      .send({
        source: { versionId: kit.versionId },
        parameters: { name: 'web shop' },
      })
      .expect(200);
    expect(response.body.nodes).toEqual([
      expect.objectContaining({
        key: '',
        parentKey: null,
        kind: 'starter-kit',
        name: 'shop',
        status: 'draft',
        sha256: kit.sha256,
      }),
      expect.objectContaining({
        key: 'project',
        parentKey: '',
        kind: 'template',
        name: 'project',
        version: '1.0.0',
        versionId: project.versionId,
        sha256: project.sha256,
        parameters: { name: 'web shop', theme: 'default' },
      }),
      expect.objectContaining({
        key: 'app',
        versionId: entities.versionId,
        parameters: {
          appName: 'WebShop',
          entities: [{ name: 'order' }],
          withTests: true,
          features: { cache: false },
        },
      }),
    ]);
    expect(response.body.resources).toEqual([
      {
        key: 'project',
        origin: 'project',
        service: 'polis',
        type: 'project',
        request: { name: 'web shop', slug: 'web-shop', description: '' },
        dependsOn: [],
      },
    ]);
    expect(
      response.body.files.map((f: { path: string; encoding: string }) => [
        f.path,
        f.encoding,
      ]),
    ).toEqual([
      ['README.md', 'utf8'],
      ['app/README.md', 'utf8'],
      ['app/app/OrderController.php', 'utf8'],
      ['app/config/features.php', 'utf8'],
      ['app/public/favicon.ico', 'utf8'],
      ['app/tests/OrderTest.php', 'utf8'],
      ['logo.png', 'base64'],
    ]);
    expect(response.body.files[0]).not.toHaveProperty('content');
    expect(response.body.inputsSha256).toMatch(/^[0-9a-f]{64}$/);

    // The same request, the same output.
    const again = await viewer
      .post(`${base()}/compositions`)
      .send({
        source: { versionId: kit.versionId },
        parameters: { name: 'web shop' },
      })
      .expect(200);
    expect(again.body.inputsSha256).toBe(response.body.inputsSha256);
    expect(again.body.outputSha256).toBe(response.body.outputSha256);
  });

  it('renders with the files’ contents, and a template by its ref', async () => {
    const { kit } = await catalog();
    const rendered = await member
      .post(`${base()}/renders`)
      .send({
        source: { versionId: kit.versionId },
        parameters: { name: 'web shop', withApp: false },
      })
      .expect(200);
    expect(rendered.body.files).toEqual([
      expect.objectContaining({
        path: 'README.md',
        encoding: 'utf8',
        content: '# web shop\n',
        conflicts: 'refuse',
      }),
      expect.objectContaining({
        path: 'logo.png',
        encoding: 'base64',
        content: 'iVBORw0KGgo=',
      }),
    ]);
    expect(rendered.body.nodes.map((n: { key: string }) => n.key)).toEqual([
      '',
      'project',
    ]);

    const byRef = await member
      .post(`${base()}/renders`)
      .send({
        source: { ref: 'template:laravel-entities@^1' },
        parameters: { appName: 'Shop', withTests: false },
      })
      .expect(200);
    expect(
      byRef.body.files.find((f: { path: string }) => f.path === 'README.md')
        .content,
    ).toBe('# Shop\n');
  });

  it('refuses with every problem: parameters, unresolved versions', async () => {
    const { kit } = await catalog();
    const invalid = await member
      .post(`${base()}/compositions`)
      .send({
        source: { versionId: kit.versionId },
        parameters: { name: 'x', other: 1 },
      })
      .expect(409);
    expect(invalid.body).toMatchObject({
      code: 'PARAMETERS_INVALID',
      problems: [
        { path: '/other', message: "/other isn't a parameter." },
        {
          path: '/name',
          message: '/name must NOT have fewer than 3 characters.',
        },
      ],
    });

    const later = await version(
      'starter-kits',
      'later',
      shopKit('1.0.0', '^2').map((f) =>
        f.path === 'archeion.yaml'
          ? { ...f, content: f.content.replace('name: shop', 'name: later') }
          : f,
      ),
      false,
    );
    const unresolved = await member
      .post(`${base()}/compositions`)
      .send({
        source: { versionId: later.versionId },
        parameters: { name: 'web shop' },
      })
      .expect(409);
    expect(unresolved.body).toMatchObject({
      code: 'DEPENDENCY_UNRESOLVED',
      problems: [
        {
          path: 'app',
          message:
            'No published version of template laravel-entities satisfies ^2.',
        },
      ],
    });
  });

  it('finds only the organization’s versions, and needs exactly one source', async () => {
    const { kit } = await catalog();
    // Another organization's member, through their own organization: not found.
    const otherId = uuidv7();
    const other = await asMember(app, otherId, ['admin']);
    await other
      .post(`/v1/organizations/${otherId}/compositions`)
      .send({ source: { versionId: kit.versionId } })
      .expect(404);
    await member
      .post(`${base()}/compositions`)
      .send({ source: { versionId: uuidv7() } })
      .expect(404);
    await member
      .post(`${base()}/compositions`)
      .send({ source: { ref: 'template:nowhere@^1' } })
      .expect(404);
    await member
      .post(`${base()}/compositions`)
      .send({ source: {} })
      .expect(400);
    await member
      .post(`${base()}/compositions`)
      .send({
        source: { versionId: kit.versionId, ref: 'template:project@^1' },
      })
      .expect(400);
  });

  it('keeps a render as a zip in a project, with the caller’s token (a scaffold)', async () => {
    const { kit, entities, project } = await catalog();
    const projectId = uuidv7();
    const rendered = await member
      .post(`${base()}/renders?as=zip`)
      .send({
        source: { versionId: entities.versionId },
        parameters: { appName: 'Shop', withTests: false },
        projectId,
      })
      .expect(200);
    const archive = rendered.body.archive as {
      fileId: string;
      sha256: string;
      fileName: string;
    };
    expect(archive).toEqual({
      fileId: expect.any(String),
      projectId,
      fileName: 'laravel-entities-1.0.0.zip',
      sizeBytes: expect.any(Number),
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(rendered.body.files[0]).not.toHaveProperty('content');
    const kept = store.projectFiles.get(archive.fileId);
    expect(kept).toMatchObject({ organizationId, projectId });
    // Uploaded as the caller: Loculus checks file:write in the project.
    expect(kept?.token).toMatch(/^ey[\w-]+\.[\w-]+\.[\w-]+$/);
    expect([...unzipPackage(kept!.zip).keys()].sort()).toEqual(
      (rendered.body.files as { path: string }[]).map((f) => f.path).sort(),
    );

    // The same render twice is the same zip.
    const again = await member
      .post(`${base()}/renders?as=zip`)
      .send({
        source: { versionId: entities.versionId },
        parameters: { appName: 'Shop', withTests: false },
        projectId,
      })
      .expect(200);
    expect(again.body.archive.sha256).toBe(archive.sha256);

    // A kit making resources keeps only its files: resources are a plan's.
    const withResources = await member
      .post(`${base()}/renders?as=zip`)
      .send({
        source: { versionId: kit.versionId },
        parameters: { name: 'web shop' },
        projectId,
      })
      .expect(200);
    expect(withResources.body.resources).toHaveLength(1);
    const kitZip = store.projectFiles.get(withResources.body.archive.fileId);
    expect([...unzipPackage(kitZip!.zip).keys()].sort()).toEqual(
      (withResources.body.files as { path: string }[])
        .map((f) => f.path)
        .sort(),
    );

    // Nothing but resources: nothing to keep.
    const onlyResources = await member
      .post(`${base()}/renders?as=zip`)
      .send({
        source: { versionId: project.versionId },
        parameters: { name: 'web shop' },
        projectId,
      })
      .expect(409);
    expect(onlyResources.body.code).toBe('RENDER_FAILED');

    // projectId only with as=zip, and as=zip needs one.
    await member
      .post(`${base()}/renders?as=zip`)
      .send({ source: { versionId: entities.versionId } })
      .expect(400);
    await member
      .post(`${base()}/renders`)
      .send({ source: { versionId: entities.versionId }, projectId })
      .expect(400);

    // Loculus refusing the caller is passed on.
    store.refuseProjectFiles = true;
    await member
      .post(`${base()}/renders?as=zip`)
      .send({
        source: { versionId: entities.versionId },
        parameters: { appName: 'Shop' },
        projectId,
      })
      .expect(403);
  });

  it('lets platform services compose (Hephaestus checking a scaffold), not render', async () => {
    const { entities } = await catalog();
    const hephaestus = await asPlatform(app, ['platform:read']);
    const composed = await hephaestus
      .post(`${base()}/compositions`)
      .send({
        source: { versionId: entities.versionId },
        parameters: { appName: 'Shop' },
      })
      .expect(200);
    expect(composed.body.nodes[0]).toMatchObject({
      versionId: entities.versionId,
      status: 'published',
    });
    await hephaestus
      .post(`${base()}/renders`)
      .send({ source: { versionId: entities.versionId } })
      .expect(403);
  });

  it('is a 503 when Loculus doesn’t answer', async () => {
    const { kit } = await catalog();
    store.down = true;
    await member
      .post(`${base()}/compositions`)
      .send({
        source: { versionId: kit.versionId },
        parameters: { name: 'web shop' },
      })
      .expect(503);
  });

  // The seed script runs twice as child processes: slow on CI's runners.
  it('seeds the examples, once, and composes them', async () => {
    await app.listen(0);
    const { port } = (
      app.getHttpServer() as unknown as Server
    ).address() as AddressInfo;
    const seed = () =>
      promisify(execFile)(
        process.execPath,
        [fileURLToPath(new URL('../scripts/seed.ts', import.meta.url))],
        {
          env: {
            ...process.env,
            ARCHEION_URL: `http://127.0.0.1:${port}`,
            ARCHEION_TOKEN: token,
            ORGANIZATION_ID: organizationId,
          },
        },
      );
    const token = await tokens.user({
      sub: 'user-1',
      organizationId,
      roles: ['admin'],
    });
    const first = await seed();
    expect(first.stdout).toContain('✓ laravel-application@1.0.0 published');
    expect(first.stdout).toContain('✓ laravel-feature@1.0.0 published');
    expect(first.stdout).toContain('✓ slidev-presentation@1.0.0 published');
    expect(first.stdout).toContain('✓ project-agent@1.0.0 published');
    expect(first.stdout).toContain('✓ setup-agent@1.0.0 published');
    expect(first.stdout).toContain('✓ laravel-project@1.0.0 published');
    expect(first.stdout).toContain('✓ release-review@1.0.0 published');
    const again = await seed();
    expect(again.stdout).toContain('· laravel-feature@1.0.0 is there already');

    const rendered = await member
      .post(`${base()}/renders`)
      .send({
        source: { ref: 'template:laravel-feature@^1' },
        parameters: { feature: 'Invoice' },
      })
      .expect(200);
    expect(rendered.body.files.map((f: { path: string }) => f.path)).toContain(
      'app/Http/Controllers/InvoiceController.php',
    );
    const slides = await member
      .post(`${base()}/renders`)
      .send({
        source: { ref: 'starter-kit:slidev-presentation@^1' },
        parameters: { title: 'Demo', theme: 'default' },
      })
      .expect(200);
    expect(
      slides.body.files.find((f: { path: string }) => f.path === 'slides.md')
        .content,
    ).toContain('theme: default\n');
  }, 30_000);
});
