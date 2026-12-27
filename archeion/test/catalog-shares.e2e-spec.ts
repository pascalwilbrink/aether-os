import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import type { PackageFileInput } from '@archeion/packages';

import {
  filesTemplate,
  resourceTemplate,
  starterKit,
} from '../libs/packages/src/testing/packages.js';
import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

type Kind = 'templates' | 'starter-kits';

interface Org {
  id: string;
  admin: Client;
  member: Client;
}

describe('Sharing templates and starter kits between organizations (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let a: Org;
  let b: Org;
  let c: Org;

  const org = async (): Promise<Org> => {
    const id = uuidv7();
    return {
      id,
      admin: await asMember(app, id, ['admin']),
      member: await asMember(app, id, ['member']),
    };
  };

  /** Creates and publishes an item; its ID and its version's. */
  const publish = async (
    owner: Org,
    kind: Kind,
    name: string,
    files: PackageFileInput[],
    type?: 'resource' | 'files',
  ): Promise<{ itemId: string; versionId: string }> => {
    const base = `/v1/organizations/${owner.id}/${kind}`;
    const item = (
      await owner.member
        .post(base)
        .send(type ? { name, type } : { name })
        .expect(201)
    ).body as { id: string };
    const version = (
      await owner.member
        .post(`${base}/${item.id}/versions`)
        .send({ files })
        .expect(201)
    ).body as { id: string };
    await owner.admin
      .post(`${base}/${item.id}/versions/${version.id}/publish`)
      .expect(200);
    return { itemId: item.id, versionId: version.id };
  };

  const offer = (owner: Org, kind: Kind, itemId: string, to: Org) =>
    owner.admin
      .post(`/v1/organizations/${owner.id}/${kind}/${itemId}/shares`)
      .send({ organizationId: to.id });

  const compose = (by: Org, source: object) =>
    by.member
      .post(`/v1/organizations/${by.id}/compositions`)
      .send({ source, parameters: { name: 'Shop' } });

  const incoming = (to: Org, shareId: string) =>
    `/v1/organizations/${to.id}/catalog-shares/${shareId}`;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    a = await org();
    b = await org();
    c = await org();
  });

  afterEach(async () => {
    await app.close();
  });

  it('offers a kit, which the other organization reads, accepts and composes with its owner’s dependencies', async () => {
    const project = await publish(
      a,
      'templates',
      'project',
      resourceTemplate('project'),
      'resource',
    );
    const kit = await publish(
      a,
      'starter-kits',
      'laravel-app',
      starterKit('laravel-app'),
    );

    // Only owners and admins offer; not to themselves, nor to an unknown organization.
    await a.member
      .post(`/v1/organizations/${a.id}/starter-kits/${kit.itemId}/shares`)
      .send({ organizationId: b.id })
      .expect(403);
    await offer(a, 'starter-kits', kit.itemId, a).expect(400);
    const stranger = uuidv7();
    polis.unknown.add(stranger);
    await a.admin
      .post(`/v1/organizations/${a.id}/starter-kits/${kit.itemId}/shares`)
      .send({ organizationId: stranger })
      .expect(404);

    const offered = (await offer(a, 'starter-kits', kit.itemId, b).expect(201))
      .body as { id: string; status: string };
    expect(offered).toMatchObject({
      kind: 'starter-kit',
      itemId: kit.itemId,
      name: 'laravel-app',
      ownerOrganizationId: a.id,
      ownerOrganizationName: `Organization ${a.id.slice(0, 8)}`,
      organizationId: b.id,
      status: 'offered',
      item: {
        displayName: 'Laravel application',
        templateType: null,
        latestVersion: { id: kit.versionId, version: '1.0.0' },
      },
      version: 1,
    });
    // Offering again returns it as it is.
    expect(
      (await offer(a, 'starter-kits', kit.itemId, b).expect(200)).body,
    ).toMatchObject({ id: offered.id, status: 'offered', version: 1 });
    expect(
      (
        await a.member
          .get(`/v1/organizations/${a.id}/starter-kits/${kit.itemId}/shares`)
          .expect(200)
      ).body.items,
    ).toHaveLength(1);

    // The other organization sees it and its versions, but can't use it yet.
    const listed = (
      await b.member
        .get(`/v1/organizations/${b.id}/catalog-shares?status=offered`)
        .expect(200)
    ).body as { items: { id: string }[] };
    expect(listed.items.map((s) => s.id)).toEqual([offered.id]);
    await c.member
      .get(`/v1/organizations/${c.id}/catalog-shares/${offered.id}`)
      .expect(404);
    const versions = (
      await b.member.get(`${incoming(b, offered.id)}/versions`).expect(200)
    ).body as { items: { id: string; starterKitId: string }[] };
    expect(versions.items).toEqual([
      expect.objectContaining({ id: kit.versionId, starterKitId: kit.itemId }),
    ]);
    await b.member
      .get(`${incoming(b, offered.id)}/versions/${kit.versionId}`)
      .expect(200);
    await compose(b, { versionId: kit.versionId }).expect(404);
    await compose(b, { ref: 'starter-kit:laravel-app@^1' }).expect(404);

    // A member can't decide; an admin accepts.
    await b.member.post(`${incoming(b, offered.id)}/accept`).expect(403);
    expect(
      (await b.admin.post(`${incoming(b, offered.id)}/accept`).expect(200))
        .body,
    ).toMatchObject({ status: 'accepted', decidedBy: 'user-1', version: 2 });

    // Its own `project` doesn't stand in for the shared kit's dependency.
    await publish(
      b,
      'templates',
      'project',
      resourceTemplate('project'),
      'resource',
    );
    const byId = (await compose(b, { versionId: kit.versionId }).expect(200))
      .body as { nodes: { name: string; versionId: string }[] };
    expect(byId.nodes.map((n) => [n.name, n.versionId])).toEqual([
      ['laravel-app', kit.versionId],
      ['project', project.versionId],
    ]);
    const byRef = (
      await compose(b, { ref: 'starter-kit:laravel-app@^1' }).expect(200)
    ).body as { nodes: { versionId: string }[] };
    expect(byRef.nodes[0].versionId).toBe(kit.versionId);
    // A template A didn't share isn't B's by ID.
    await compose(b, { versionId: project.versionId }).expect(404);

    // Declined, it's no longer used, nor its versions read.
    await b.admin.post(`${incoming(b, offered.id)}/decline`).expect(200);
    await compose(b, { versionId: kit.versionId }).expect(404);
    await b.member.get(`${incoming(b, offered.id)}/versions`).expect(404);

    // Revoked, it's gone from B's view; offered again, it's back.
    expect(
      (
        await a.admin
          .post(
            `/v1/organizations/${a.id}/starter-kits/${kit.itemId}/shares/${offered.id}/revoke`,
          )
          .expect(200)
      ).body,
    ).toMatchObject({ status: 'revoked', revokedAt: expect.any(String) });
    await b.member.get(incoming(b, offered.id)).expect(404);
    await b.admin.post(`${incoming(b, offered.id)}/accept`).expect(404);
    expect(
      (await offer(a, 'starter-kits', kit.itemId, b).expect(201)).body,
    ).toMatchObject({ id: offered.id, status: 'offered', decidedBy: null });

    const events = (await outboxEvents(app)).filter((e) =>
      e.eventType.startsWith('catalog-share.'),
    );
    expect(
      events.map((e) => [e.eventType, e.organizationId, e.aggregateVersion]),
    ).toEqual([
      ['catalog-share.offered', a.id, 1],
      ['catalog-share.accepted', b.id, 2],
      ['catalog-share.declined', b.id, 3],
      ['catalog-share.revoked', a.id, 4],
      ['catalog-share.offered', a.id, 5],
    ]);
    expect(events[1].payload).toEqual({
      shareId: offered.id,
      kind: 'starter-kit',
      itemId: kit.itemId,
      name: 'laravel-app',
      ownerOrganizationId: a.id,
      organizationId: b.id,
      status: 'accepted',
    });
  });

  it('refuses a second accepted share of the same name, and never passes on what was shared with the owner', async () => {
    // C shares a template with A, which A's own kit uses.
    const widget = await publish(
      c,
      'templates',
      'widget',
      filesTemplate('widget'),
      'files',
    );
    const toA = (await offer(c, 'templates', widget.itemId, a).expect(201))
      .body as { id: string };
    await a.admin.post(`${incoming(a, toA.id)}/accept`).expect(200);
    const kit = await publish(
      a,
      'starter-kits',
      'shop',
      starterKit('shop', '1.0.0', ['template:widget@^1']),
    );
    const own = (await compose(a, { versionId: kit.versionId }).expect(200))
      .body as { nodes: { versionId: string }[] };
    expect(own.nodes[1].versionId).toBe(widget.versionId);

    // A shares the kit with B: B can't compose it, the widget being C's.
    const toB = (await offer(a, 'starter-kits', kit.itemId, b).expect(201))
      .body as { id: string };
    await b.admin.post(`${incoming(b, toB.id)}/accept`).expect(200);
    const refused = (await compose(b, { versionId: kit.versionId }).expect(409))
      .body as { code: string };
    expect(refused.code).toBe('DEPENDENCY_UNRESOLVED');

    // C's own `shop` can be offered to B, but not accepted beside A's.
    const other = await publish(
      c,
      'starter-kits',
      'shop',
      starterKit('shop', '1.0.0', ['template:widget@^1']),
    );
    const second = (await offer(c, 'starter-kits', other.itemId, b).expect(201))
      .body as { id: string };
    const taken = (
      await b.admin.post(`${incoming(b, second.id)}/accept`).expect(409)
    ).body as { code: string };
    expect(taken.code).toBe('CATALOG_SHARE_NAME_TAKEN');
    await b.admin.post(`${incoming(b, toB.id)}/decline`).expect(200);
    await b.admin.post(`${incoming(b, second.id)}/accept`).expect(200);
    // C's kit finds C's widget.
    await compose(b, { ref: 'starter-kit:shop@^1' }).expect(200);
  });

  it('offers only active items, and leaves an archived one’s versions usable by ID', async () => {
    const template = await publish(
      a,
      'templates',
      'project',
      resourceTemplate('project'),
      'resource',
    );
    const share = (await offer(a, 'templates', template.itemId, b).expect(201))
      .body as { id: string };
    await b.admin.post(`${incoming(b, share.id)}/accept`).expect(200);
    await a.member
      .post(`/v1/organizations/${a.id}/templates/${template.itemId}/archive`)
      .expect(200);

    const refused = (
      await offer(a, 'templates', template.itemId, c).expect(409)
    ).body as { code: string };
    expect(refused.code).toBe('CATALOG_ARCHIVED');
    expect(
      (await b.member.get(incoming(b, share.id)).expect(200)).body,
    ).toMatchObject({ status: 'accepted', item: { status: 'archived' } });
    await compose(b, { versionId: template.versionId }).expect(200);
    await compose(b, { ref: 'template:project@^1' }).expect(404);
  });

  it('keeps a suspended organization from offering or accepting', async () => {
    const template = await publish(
      a,
      'templates',
      'project',
      resourceTemplate('project'),
      'resource',
    );
    const share = (await offer(a, 'templates', template.itemId, b).expect(201))
      .body as { id: string };
    polis.suspended.add(b.id);
    expect(
      (await b.admin.post(`${incoming(b, share.id)}/accept`).expect(409)).body,
    ).toMatchObject({ code: 'ORGANIZATION_SUSPENDED' });
    polis.suspended.add(a.id);
    await offer(a, 'templates', template.itemId, c).expect(409);
  });
});
