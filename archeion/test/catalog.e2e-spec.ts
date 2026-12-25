import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import {
  filesTemplate,
  resourceTemplate,
  starterKit,
  withFile,
} from '../libs/packages/src/testing/packages.js';
import { asMember, asPlatform, createApp, type Client } from './app.js';
import type { FakePackageStore } from './fake-package-store.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

describe('Catalog (e2e)', () => {
  let app: INestApplication<App>;
  let store: FakePackageStore;
  let polis: FakePolis;
  let organizationId: string;
  let admin: Client;
  let member: Client;
  let viewer: Client;

  const base = () => `/v1/organizations/${organizationId}`;

  beforeEach(async () => {
    ({ app, store, polis } = await createApp());
    organizationId = uuidv7();
    admin = await asMember(app, organizationId, ['admin']);
    member = await asMember(app, organizationId, ['member']);
    viewer = await asMember(app, organizationId, ['viewer']);
  });

  afterEach(async () => {
    await app.close();
  });

  const createTemplate = async (
    name: string,
    type: 'files' | 'resource' = 'files',
  ) =>
    (await member.post(`${base()}/templates`).send({ name, type }).expect(201))
      .body as { id: string; version: number };

  const publishedTemplate = async (
    name: string,
    versions: string[],
    files: (
      name: string,
      version: string,
    ) => ReturnType<typeof filesTemplate> = resourceTemplate,
  ) => {
    const template = await createTemplate(
      name,
      files === resourceTemplate ? 'resource' : 'files',
    );
    for (const version of versions) {
      const created = await member
        .post(`${base()}/templates/${template.id}/versions`)
        .send({ files: files(name, version) })
        .expect(201);
      await admin
        .post(
          `${base()}/templates/${template.id}/versions/${created.body.id}/publish`,
        )
        .expect(200);
    }
    return template;
  };

  it('creates a template, a draft version and publishes it', async () => {
    const template = await createTemplate('laravel-feature');
    expect(template).toMatchObject({
      name: 'laravel-feature',
      type: 'files',
      displayName: 'laravel-feature',
      status: 'active',
      latestVersion: null,
      draftVersionId: null,
      version: 1,
    });

    const draft = await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({ files: filesTemplate() })
      .expect(201);
    expect(draft.headers.location).toBe(
      `${base()}/templates/${template.id}/versions/${draft.body.id}`,
    );
    expect(draft.body).toMatchObject({
      templateId: template.id,
      version: '1.0.0',
      status: 'draft',
      manifest: { kind: 'Template', metadata: { name: 'laravel-feature' } },
      parametersSchema: { type: 'object' },
      package: { fileCount: 7 },
      publishedAt: null,
    });
    expect(draft.headers.etag).toBe(`"${draft.body.revision}"`);
    const stored = store.files.get([...store.files.keys()][0] as string);
    expect(stored).toMatchObject({
      organizationId,
      fileName: 'laravel-feature-1.0.0.zip',
      sha256: draft.body.package.sha256,
    });

    // Members write; only owners and admins publish.
    await member
      .post(
        `${base()}/templates/${template.id}/versions/${draft.body.id}/publish`,
      )
      .expect(403);
    const published = await admin
      .post(
        `${base()}/templates/${template.id}/versions/${draft.body.id}/publish`,
      )
      .expect(200);
    expect(published.body).toMatchObject({
      status: 'published',
      publishedBy: 'user-1',
    });

    // The latest version gives the template its manifest's words.
    const read = await viewer
      .get(`${base()}/templates/${template.id}`)
      .expect(200);
    expect(read.body).toMatchObject({
      displayName: 'Laravel feature',
      description: 'A controller, a service and a repository.',
      category: 'laravel',
      tags: ['php', 'laravel'],
      latestVersion: { id: draft.body.id, version: '1.0.0' },
      draftVersionId: null,
    });

    // A published version never changes.
    const again = await member
      .put(`${base()}/templates/${template.id}/versions/${draft.body.id}`)
      .send({ files: filesTemplate('laravel-feature', '1.0.1') })
      .expect(409);
    expect(again.body.code).toBe('CATALOG_VERSION_NOT_DRAFT');

    const events = (await outboxEvents(app)).map((event) => event.eventType);
    expect(events).toEqual([
      'template.created',
      'template-version.created',
      'template-version.published',
      'template.updated',
    ]);
    const versions = (await outboxEvents(app)).map((e) => e.aggregateVersion);
    expect(versions).toEqual([1, 2, 3, 4]);
  });

  it('refuses an invalid package with every problem, storing nothing', async () => {
    const template = await createTemplate('laravel-feature');
    const refused = await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({
        files: [
          ...withFile(filesTemplate(), 'schema.json', '{"type":"string"}'),
          { path: 'stray.txt', content: 'x', encoding: 'utf8' },
        ],
      })
      .expect(409);
    expect(refused.body).toMatchObject({
      code: 'PACKAGE_INVALID',
      problems: expect.arrayContaining([
        expect.objectContaining({ path: 'schema.json' }),
        expect.objectContaining({ path: 'stray.txt' }),
      ]),
    });

    // The package must be this template's.
    const other = await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({ files: resourceTemplate('project') })
      .expect(409);
    expect(other.body.problems.map((p: { path: string }) => p.path)).toEqual([
      'archeion.yaml#metadata.name',
      'archeion.yaml#spec',
    ]);
    expect(store.files.size).toBe(0);
  });

  it('keeps one draft, replaces its package and removes the old file', async () => {
    const template = await createTemplate('laravel-feature');
    const draft = await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({ files: filesTemplate() })
      .expect(201);
    const second = await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({ files: filesTemplate('laravel-feature', '1.1.0') })
      .expect(409);
    expect(second.body.code).toBe('CATALOG_DRAFT_EXISTS');

    const [oldFile] = [...store.files.keys()];
    // A stale If-Match is refused.
    await member
      .put(`${base()}/templates/${template.id}/versions/${draft.body.id}`)
      .set('if-match', '"99"')
      .send({ files: filesTemplate('laravel-feature', '1.1.0') })
      .expect(412);
    const replaced = await member
      .put(`${base()}/templates/${template.id}/versions/${draft.body.id}`)
      .set('if-match', `"${draft.body.revision}"`)
      .send({ files: filesTemplate('laravel-feature', '1.1.0') })
      .expect(200);
    expect(replaced.body).toMatchObject({ version: '1.1.0', status: 'draft' });
    expect(replaced.body.revision).toBe(draft.body.revision + 1);
    expect(store.removed).toEqual([oldFile]);
    expect(store.files.size).toBe(1);
  });

  it('refuses a version number twice, and the store being down', async () => {
    const template = await publishedTemplate('project', ['1.0.0']);
    const taken = await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({ files: resourceTemplate('project', '1.0.0') })
      .expect(409);
    expect(taken.body.code).toBe('CATALOG_VERSION_TAKEN');

    store.down = true;
    await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({ files: resourceTemplate('project', '1.1.0') })
      .expect(503);
  });

  it('keeps the highest published version as the latest, through deprecation', async () => {
    const template = await publishedTemplate('project', [
      '1.0.0',
      '2.0.0',
      '1.5.0',
    ]);
    const read = async () =>
      (await viewer.get(`${base()}/templates/${template.id}`).expect(200))
        .body as { latestVersion: { id: string; version: string } };
    const latest = (await read()).latestVersion;
    expect(latest.version).toBe('2.0.0');

    await admin
      .post(
        `${base()}/templates/${template.id}/versions/${latest.id}/deprecate`,
      )
      .expect(200);
    expect((await read()).latestVersion.version).toBe('1.5.0');
    // Deprecating again changes nothing; publishing a deprecated one is refused.
    await admin
      .post(
        `${base()}/templates/${template.id}/versions/${latest.id}/deprecate`,
      )
      .expect(200);
    const back = await admin
      .post(`${base()}/templates/${template.id}/versions/${latest.id}/publish`)
      .expect(409);
    expect(back.body.code).toBe('CATALOG_VERSION_INVALID_TRANSITION');

    const deprecated = await viewer
      .get(`${base()}/templates/${template.id}/versions?status=deprecated`)
      .expect(200);
    expect(
      deprecated.body.items.map((v: { version: string }) => v.version),
    ).toEqual(['2.0.0']);
  });

  it('publishes a starter kit only when its dependencies resolve, without cycles', async () => {
    const kit = (
      await member
        .post(`${base()}/starter-kits`)
        .send({ name: 'laravel-app' })
        .expect(201)
    ).body as { id: string };
    const draft = await member
      .post(`${base()}/starter-kits/${kit.id}/versions`)
      .send({ files: starterKit() })
      .expect(201);
    expect(draft.body).toMatchObject({ starterKitId: kit.id, status: 'draft' });

    const unresolved = await admin
      .post(
        `${base()}/starter-kits/${kit.id}/versions/${draft.body.id}/publish`,
      )
      .expect(409);
    expect(unresolved.body).toMatchObject({
      code: 'DEPENDENCY_UNRESOLVED',
      problems: [
        {
          path: 'dependencies.part-1',
          message: 'No published template project has a version in ^1.0.0.',
        },
      ],
    });

    await publishedTemplate('project', ['1.0.0']);
    await admin
      .post(
        `${base()}/starter-kits/${kit.id}/versions/${draft.body.id}/publish`,
      )
      .expect(200);

    // base depends on laravel-app, so laravel-app@2 depending on base is a cycle.
    const baseKit = (
      await member
        .post(`${base()}/starter-kits`)
        .send({ name: 'base' })
        .expect(201)
    ).body as { id: string };
    const baseDraft = await member
      .post(`${base()}/starter-kits/${baseKit.id}/versions`)
      .send({
        files: starterKit('base', '1.0.0', ['starter-kit:laravel-app@^1.0.0']),
      })
      .expect(201);
    await admin
      .post(
        `${base()}/starter-kits/${baseKit.id}/versions/${baseDraft.body.id}/publish`,
      )
      .expect(200);
    const next = await member
      .post(`${base()}/starter-kits/${kit.id}/versions`)
      .send({
        files: starterKit('laravel-app', '1.1.0', ['starter-kit:base@^1.0.0']),
      })
      .expect(201);
    const cycle = await admin
      .post(`${base()}/starter-kits/${kit.id}/versions/${next.body.id}/publish`)
      .expect(409);
    expect(cycle.body).toMatchObject({
      code: 'DEPENDENCY_CYCLE',
      problems: [
        {
          path: 'dependencies.part-1',
          message:
            'It comes back to laravel-app: laravel-app → base → laravel-app.',
        },
      ],
    });
  });

  it('lists with filters and cursors, and keeps names unique per kind', async () => {
    for (const name of ['alpha', 'beta', 'gamma']) await createTemplate(name);
    await createTemplate('delta', 'resource');
    const taken = await member
      .post(`${base()}/templates`)
      .send({ name: 'alpha', type: 'files' })
      .expect(409);
    expect(taken.body.code).toBe('CATALOG_NAME_TAKEN');
    // A starter kit may share a template's name.
    await member
      .post(`${base()}/starter-kits`)
      .send({ name: 'alpha' })
      .expect(201);

    const first = await viewer.get(`${base()}/templates?limit=2`).expect(200);
    expect(first.body.items.map((t: { name: string }) => t.name)).toEqual([
      'delta',
      'gamma',
    ]);
    const second = await viewer
      .get(`${base()}/templates?limit=2&cursor=${first.body.nextCursor}`)
      .expect(200);
    expect(second.body.items.map((t: { name: string }) => t.name)).toEqual([
      'beta',
      'alpha',
    ]);
    expect(second.body.nextCursor).toBeNull();
    await viewer
      .get(
        `${base()}/templates?limit=2&type=files&cursor=${first.body.nextCursor}`,
      )
      .expect(400);

    const resources = await viewer
      .get(`${base()}/templates?type=resource`)
      .expect(200);
    expect(resources.body.items.map((t: { name: string }) => t.name)).toEqual([
      'delta',
    ]);
    const search = await viewer.get(`${base()}/templates?q=amm`).expect(200);
    expect(search.body.items.map((t: { name: string }) => t.name)).toEqual([
      'gamma',
    ]);
  });

  it('archives, refusing changes afterwards and hiding it by default', async () => {
    const template = await createTemplate('laravel-feature');
    await member
      .put(`${base()}/templates/${template.id}`)
      .send({
        displayName: 'Feature',
        description: 'd',
        category: null,
        tags: ['x'],
      })
      .expect(200);
    await member.post(`${base()}/templates/${template.id}/archive`).expect(200);
    await member.post(`${base()}/templates/${template.id}/archive`).expect(200);
    const refused = await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({ files: filesTemplate() })
      .expect(409);
    expect(refused.body.code).toBe('CATALOG_ARCHIVED');
    const active = await viewer.get(`${base()}/templates`).expect(200);
    expect(active.body.items).toEqual([]);
    const all = await viewer.get(`${base()}/templates?status=all`).expect(200);
    expect(all.body.items).toHaveLength(1);
  });

  it('checks permissions, tenancy and suspended organizations', async () => {
    await viewer
      .post(`${base()}/templates`)
      .send({ name: 'x1', type: 'files' })
      .expect(403);
    const template = await createTemplate('laravel-feature');

    // Another organization's template is a 404.
    const outsider = await asMember(app, uuidv7(), ['owner']);
    await outsider
      .get(`/v1/organizations/${organizationId}/templates/${template.id}`)
      .expect(404);
    // A template isn't a starter kit.
    await viewer.get(`${base()}/starter-kits/${template.id}`).expect(404);

    // Platform services read with their own token.
    const platform = await asPlatform(app, ['platform:read']);
    await platform.get(`${base()}/templates/${template.id}`).expect(200);
    await platform
      .post(`${base()}/templates`)
      .send({ name: 'x2', type: 'files' })
      .expect(403);

    polis.suspended.add(organizationId);
    const suspended = await member
      .post(`${base()}/templates`)
      .send({ name: 'x3', type: 'files' })
      .expect(409);
    expect(suspended.body.code).toBe('ORGANIZATION_SUSPENDED');
  });

  it('downloads a version’s package through a signed URL', async () => {
    const template = await createTemplate('laravel-feature');
    const draft = await member
      .post(`${base()}/templates/${template.id}/versions`)
      .send({ files: filesTemplate() })
      .expect(201);
    const download = await viewer
      .get(
        `${base()}/templates/${template.id}/versions/${draft.body.id}/package`,
      )
      .expect(200);
    expect(download.body).toMatchObject({
      url: expect.stringContaining('https://storage.invalid/'),
      sizeBytes: draft.body.package.sizeBytes,
      sha256: draft.body.package.sha256,
    });
    const fileId = [...store.files.keys()][0] as string;
    expect(store.contents(fileId).get('partials/header.hbs')).toBe(
      '// Generated by Archeion\n',
    );
  });

  it('validates a package without keeping it', async () => {
    const valid = await member
      .post(`${base()}/validations`)
      .send({ files: starterKit() })
      .expect(200);
    expect(valid.body).toEqual({
      valid: true,
      kind: 'StarterKit',
      name: 'laravel-app',
      version: '1.0.0',
      problems: [],
    });
    const invalid = await member
      .post(`${base()}/validations`)
      .send({ files: [{ path: 'x.txt', content: 'x', encoding: 'utf8' }] })
      .expect(200);
    expect(invalid.body).toMatchObject({ valid: false, kind: null });
    expect(store.files.size).toBe(0);
    expect(await outboxEvents(app)).toEqual([]);
  });
});
