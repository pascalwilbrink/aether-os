import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { SharedCatalogLoader, sharedCatalogDirectory } from '@archeion/catalog';
import type { PackageFileInput } from '@archeion/packages';

import {
  filesTemplate,
  resourceTemplate,
  starterKit,
  withFile,
} from '../libs/packages/src/testing/packages.js';
import { asMember, asPlatform, createApp, type Client } from './app.js';
import type { FakePackageStore } from './fake-package-store.js';
import { outboxEvents } from './outbox.js';

/** Writes packages as directories under a new temporary directory. */
function packagesDirectory(
  packages: Record<string, PackageFileInput[]>,
): string {
  const root = mkdtempSync(join(tmpdir(), 'archeion-shared-'));
  for (const [name, files] of Object.entries(packages)) {
    for (const file of files) {
      const path = join(root, name, file.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(
        path,
        file.encoding === 'base64'
          ? Buffer.from(file.content, 'base64')
          : file.content,
      );
    }
  }
  return root;
}

describe('The shared catalog (e2e)', () => {
  let app: INestApplication<App>;
  let store: FakePackageStore;
  let loader: SharedCatalogLoader;
  let organizationId: string;
  let admin: Client;
  let member: Client;
  const directories: string[] = [];

  const base = () => `/v1/organizations/${organizationId}`;
  const load = (packages: Record<string, PackageFileInput[]>) => {
    const directory = packagesDirectory(packages);
    directories.push(directory);
    return loader.load(directory);
  };

  beforeEach(async () => {
    ({ app, store } = await createApp());
    loader = app.get(SharedCatalogLoader);
    organizationId = uuidv7();
    admin = await asMember(app, organizationId, ['admin']);
    member = await asMember(app, organizationId, ['member']);
  });

  afterEach(async () => {
    await app.close();
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  // It loads, checks and publishes every example Archeion ships with, then
  // composes plans from them: more than vitest's 5 s on a busy CI runner.
  it('loads the examples Archeion ships with, once, and shows them to anyone', async () => {
    const examples = sharedCatalogDirectory();
    expect(examples).toMatch(/archeion[/\\]examples$/);
    expect(sharedCatalogDirectory('none')).toBeNull();

    expect(await loader.load(examples as string)).toEqual({
      'laravel-application': 'added',
      'laravel-feature': 'added',
      'laravel-feature-task': 'added',
      'laravel-project': 'added',
      'meeting-knowledge': 'added',
      'meeting-knowledge-agent': 'added',
      'meeting-knowledge-automation': 'added',
      'project-agent': 'added',
      'project-agent-agent': 'added',
      'project-agent-automation': 'added',
      'project-agent-skill': 'added',
      'release-review': 'added',
      'release-review-agent': 'added',
      'release-review-checklist': 'added',
      'release-review-council': 'added',
      'release-review-policy': 'added',
      'release-review-workflow': 'added',
      'setup-agent': 'added',
      'skill-curator': 'added',
      'skill-curator-agent': 'added',
      'skill-curator-skill': 'added',
      'skill-curator-task': 'added',
      'slidev-presentation': 'added',
    });
    expect(await loader.load(examples as string)).toEqual({
      'laravel-application': 'unchanged',
      'laravel-feature': 'unchanged',
      'laravel-feature-task': 'unchanged',
      'laravel-project': 'unchanged',
      'meeting-knowledge': 'unchanged',
      'meeting-knowledge-agent': 'unchanged',
      'meeting-knowledge-automation': 'unchanged',
      'project-agent': 'unchanged',
      'project-agent-agent': 'unchanged',
      'project-agent-automation': 'unchanged',
      'project-agent-skill': 'unchanged',
      'release-review': 'unchanged',
      'release-review-agent': 'unchanged',
      'release-review-checklist': 'unchanged',
      'release-review-council': 'unchanged',
      'release-review-policy': 'unchanged',
      'release-review-workflow': 'unchanged',
      'setup-agent': 'unchanged',
      'skill-curator': 'unchanged',
      'skill-curator-agent': 'unchanged',
      'skill-curator-skill': 'unchanged',
      'skill-curator-task': 'unchanged',
      'slidev-presentation': 'unchanged',
    });
    // Kept in Archeion's database, not Loculus, and without events.
    expect(store.files.size).toBe(0);
    expect(await outboxEvents(app)).toEqual([]);

    const kits = (
      await member
        .get('/v1/shared/starter-kits?name=slidev-presentation')
        .expect(200)
    ).body as {
      items: {
        id: string;
        name: string;
        organizationId: string | null;
        displayName: string;
        latestVersion: { id: string; version: string };
      }[];
    };
    expect(kits.items).toEqual([
      expect.objectContaining({
        name: 'slidev-presentation',
        organizationId: null,
        displayName: 'Slidev presentation',
        latestVersion: { id: expect.any(String), version: '1.0.0' },
      }),
    ]);
    const kit = kits.items[0];
    await member.get(`/v1/shared/starter-kits/${kit.id}`).expect(200);
    const versions = (
      await member.get(`/v1/shared/starter-kits/${kit.id}/versions`).expect(200)
    ).body as { items: { id: string; status: string; createdBy: string }[] };
    expect(versions.items).toEqual([
      expect.objectContaining({
        id: kit.latestVersion.id,
        status: 'published',
        createdBy: 'archeion',
      }),
    ]);
    await member
      .get(`/v1/shared/starter-kits/${kit.id}/versions/${kit.latestVersion.id}`)
      .expect(200);

    const templates = (
      await member.get('/v1/shared/templates?type=files').expect(200)
    ).body as { items: { name: string }[] };
    expect(templates.items.map((t) => t.name).sort()).toEqual([
      'laravel-application',
      'laravel-feature',
    ]);

    // Any valid token; none is a 401.
    const platform = await asPlatform(app, []);
    await platform.get('/v1/shared/templates').expect(200);
    await request(app.getHttpServer()).get('/v1/shared/templates').expect(401);

    // Not the organization's own, and never through its routes.
    expect(
      (await member.get(`${base()}/starter-kits`).expect(200)).body.items,
    ).toEqual([]);
    await member.get(`${base()}/starter-kits/${kit.id}`).expect(404);
    await member.get(`/v1/shared/templates/${kit.id}`).expect(404);

    // An organization composes a shared kit by reference.
    const composed = (
      await member
        .post(`${base()}/renders`)
        .send({
          source: { ref: 'starter-kit:slidev-presentation@^1' },
          parameters: { title: 'Quarterly review', author: 'Platform team' },
        })
        .expect(200)
    ).body as { nodes: { versionId: string }[]; files: { path: string }[] };
    expect(composed.nodes[0].versionId).toBe(kit.latestVersion.id);
    expect(composed.files.map((f) => f.path)).toContain('slides.md');

    // The agent kit: a plan for a new project, with no setup task (no files).
    const agentKit = (
      await member.get('/v1/shared/starter-kits?name=project-agent').expect(200)
    ).body as { items: { latestVersion: { id: string } }[] };
    const plan = (
      await member
        .post(`${base()}/provisioning-plans`)
        .set('Idempotency-Key', uuidv7())
        .send({
          source: { versionId: agentKit.items[0].latestVersion.id },
          parameters: {
            agentName: 'Research assistant',
            purpose: 'Finds what the project knows.',
            modelProvider: 'ollama',
            model: 'llama3',
          },
          project: { name: 'Research', slug: 'research' },
        })
        .expect(201)
    ).body as {
      steps: {
        key: string;
        service: string;
        type: string;
        projectId: string | null;
      }[];
      files: unknown[];
    };
    expect(plan.files).toEqual([]);
    expect(
      plan.steps.map((step) => [
        step.key,
        step.service,
        step.type,
        step.projectId,
      ]),
    ).toEqual([
      ['project', 'polis', 'project', null],
      ['skill', 'agora', 'skill', null],
      ['agent', 'agora', 'agent', null],
      ['work', 'kairos', 'automation', '$ref:steps.project.id'],
    ]);

    // A kit that writes files, its setup task run by an agent the plan
    // makes from the shared setup-agent template.
    const presentation = (
      await member
        .post(`${base()}/provisioning-plans`)
        .set('Idempotency-Key', uuidv7())
        .send({
          source: { ref: 'starter-kit:slidev-presentation@^1' },
          parameters: { title: 'Quarterly review', author: 'Platform team' },
          project: { name: 'Review', slug: 'review' },
          setupAgent: {
            source: { ref: 'template:setup-agent@^1' },
            parameters: { modelProvider: 'ollama', model: 'llama3' },
          },
        })
        .expect(201)
    ).body as {
      steps: {
        key: string;
        origin: string;
        request: Record<string, unknown>;
        dependsOn: string[];
      }[];
    };
    expect(presentation.steps.map((step) => step.key)).toEqual([
      'project',
      'setupAgent',
      'setup',
    ]);
    expect(presentation.steps[1]).toMatchObject({
      origin: 'setup-agent@1.0.0',
      request: { name: 'Setup agent' },
    });
    expect(presentation.steps[2]).toMatchObject({
      request: { agentId: '$ref:steps.setupAgent.id' },
      dependsOn: ['project', 'setupAgent'],
    });
  }, 30_000);

  it('waits for a dependency, then publishes a kit once it’s there', async () => {
    expect(await load({ kit: starterKit('laravel-app') })).toEqual({
      'laravel-app': 'waiting',
    });
    const left = (
      await member.get('/v1/shared/starter-kits?name=laravel-app').expect(200)
    ).body as { items: { draftVersionId: string; latestVersion: null }[] };
    expect(left.items[0]).toMatchObject({
      draftVersionId: expect.any(String),
      latestVersion: null,
    });

    expect(
      await load({
        kit: starterKit('laravel-app'),
        project: resourceTemplate('project'),
      }),
    ).toEqual({ project: 'added', 'laravel-app': 'added' });
    const kit = (
      await member.get('/v1/shared/starter-kits?name=laravel-app').expect(200)
    ).body as {
      items: { draftVersionId: null; latestVersion: { version: string } }[];
    };
    expect(kit.items[0]).toMatchObject({
      draftVersionId: null,
      latestVersion: { version: '1.0.0' },
    });
  });

  it('keeps a published version when its package changes without a new version', async () => {
    await load({ feature: filesTemplate('laravel-feature') });
    const before = (
      await member.get('/v1/shared/templates?name=laravel-feature').expect(200)
    ).body as { items: { id: string; latestVersion: { id: string } }[] };
    const changed = withFile(
      filesTemplate('laravel-feature'),
      'README.md',
      '# Changed\n',
    );
    expect(await load({ feature: changed })).toEqual({
      'laravel-feature': 'unchanged',
    });
    expect(
      await load({ feature: filesTemplate('laravel-feature', '1.1.0') }),
    ).toEqual({ 'laravel-feature': 'added' });
    const after = (
      await member.get('/v1/shared/templates?name=laravel-feature').expect(200)
    ).body as { items: { id: string; latestVersion: { version: string } }[] };
    expect(after.items[0].id).toBe(before.items[0].id);
    expect(after.items[0].latestVersion.version).toBe('1.1.0');
    const versions = (
      await member
        .get(`/v1/shared/templates/${before.items[0].id}/versions`)
        .expect(200)
    ).body as { items: { version: string; status: string }[] };
    expect(versions.items.map((v) => [v.version, v.status])).toEqual([
      ['1.1.0', 'published'],
      ['1.0.0', 'published'],
    ]);
  });

  it('resolves an organization’s references after its own catalog, and a shared kit’s only in the shared one', async () => {
    await load({
      kit: starterKit('laravel-app'),
      project: resourceTemplate('project'),
      feature: filesTemplate('laravel-feature'),
    });
    const sharedProject = (
      (await member.get('/v1/shared/templates?name=project').expect(200)).body
        .items as { latestVersion: { id: string } }[]
    )[0].latestVersion.id;

    // The organization's own kit publishes with a shared dependency.
    const own = (
      await member
        .post(`${base()}/starter-kits`)
        .send({ name: 'mine' })
        .expect(201)
    ).body as { id: string };
    const draft = (
      await member
        .post(`${base()}/starter-kits/${own.id}/versions`)
        .send({
          files: starterKit('mine', '1.0.0', ['template:laravel-feature@^1']),
        })
        .expect(201)
    ).body as { id: string };
    await admin
      .post(`${base()}/starter-kits/${own.id}/versions/${draft.id}/publish`)
      .expect(200);
    const mine = (
      await member
        .post(`${base()}/compositions`)
        .send({ source: { versionId: draft.id }, parameters: { name: 'Shop' } })
        .expect(200)
    ).body as { nodes: { name: string }[] };
    expect(mine.nodes.map((n) => n.name)).toEqual(['mine', 'laravel-feature']);

    // The organization's own `project` stands in for references it makes…
    const project = (
      await member
        .post(`${base()}/templates`)
        .send({ name: 'project', type: 'resource' })
        .expect(201)
    ).body as { id: string };
    const ownProject = (
      await member
        .post(`${base()}/templates/${project.id}/versions`)
        .send({ files: resourceTemplate('project') })
        .expect(201)
    ).body as { id: string };
    await admin
      .post(
        `${base()}/templates/${project.id}/versions/${ownProject.id}/publish`,
      )
      .expect(200);
    const byRef = (
      await member
        .post(`${base()}/compositions`)
        .send({
          source: { ref: 'template:project@^1' },
          parameters: { name: 'Shop' },
        })
        .expect(200)
    ).body as { nodes: { versionId: string }[] };
    expect(byRef.nodes[0].versionId).toBe(ownProject.id);

    // …but never in a shared kit's dependencies.
    const shared = (
      await member
        .post(`${base()}/compositions`)
        .send({
          source: { ref: 'starter-kit:laravel-app@^1' },
          parameters: { name: 'Shop' },
        })
        .expect(200)
    ).body as { nodes: { name: string; versionId: string }[] };
    expect(shared.nodes.map((n) => [n.name, n.versionId])).toEqual([
      ['laravel-app', expect.any(String)],
      ['project', sharedProject],
    ]);

    // A shared version by ID, as a plan or a task's scaffold pins it.
    await member
      .post(`${base()}/compositions`)
      .send({
        source: { versionId: sharedProject },
        parameters: { name: 'Shop' },
      })
      .expect(200);
  });

  it('never offers a shared draft by ID', async () => {
    await load({ kit: starterKit('laravel-app') });
    const draftId = (
      (await member.get('/v1/shared/starter-kits?name=laravel-app').expect(200))
        .body.items as { draftVersionId: string }[]
    )[0].draftVersionId;
    await member
      .post(`${base()}/compositions`)
      .send({ source: { versionId: draftId }, parameters: { name: 'Shop' } })
      .expect(404);
  });
});
