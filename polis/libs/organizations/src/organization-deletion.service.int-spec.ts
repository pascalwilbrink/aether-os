import { NotFoundException } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { actingAs, testPrincipal } from '@aether-os/krepis/testing';
import { DepartmentsModule, DepartmentsService } from '@polis/departments';
import { TENANT_PURGE_COMPLETED } from '@polis/core';

import { outboxEvents } from '../../../test/outbox.js';
import { createTestingModule } from '../../../test/testing-module.js';
import { OrganizationDeletionPoller } from './organization-deletion.poller.js';
import { OrganizationDeletionService } from './organization-deletion.service.js';
import { OrganizationsModule } from './organizations.module.js';
import { OrganizationsService } from './organizations.service.js';

const owner = testPrincipal({
  sub: 'user-1',
  subType: 'user',
  organizationRoles: ['owner'],
});
const DAY = 24 * 60 * 60 * 1000;

describe('OrganizationDeletionService (Postgres)', () => {
  let moduleRef: TestingModule;
  let organizations: OrganizationsService;
  let deletions: OrganizationDeletionService;

  beforeEach(async () => {
    moduleRef = await createTestingModule(
      OrganizationsModule,
      DepartmentsModule,
    );
    organizations = actingAs(moduleRef.get(OrganizationsService), owner);
    deletions = actingAs(moduleRef.get(OrganizationDeletionService), owner);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  const purged = (organizationId: string, service: string) =>
    deletions.onEvent({
      source: service,
      event: {
        eventId: crypto.randomUUID(),
        eventType: TENANT_PURGE_COMPLETED,
        schemaVersion: 1,
        occurredAt: new Date(),
        organizationId,
        projectId: null,
        aggregateId: organizationId,
        aggregateVersion: 1,
        actor: null,
        payload: { organizationId, projectId: null, service, deletedRows: 3 },
      } as never,
    });

  it('asks, waits the grace period, deletes, and purges once every service has', async () => {
    const { id } = await organizations.create({ name: 'Acme', slug: 'acme' });
    await actingAs(moduleRef.get(DepartmentsService), owner).create(id, {
      name: 'Engineering',
      slug: 'engineering',
      description: 'Builds things',
    });

    await expect(
      deletions.request(id, { confirmSlug: 'acme-typo' }),
    ).rejects.toMatchObject({ code: 'CONFIRMATION_MISMATCH' });
    const now = new Date();
    const deleting = await deletions.request(id, { confirmSlug: 'acme' }, now);
    expect(deleting).toMatchObject({
      status: 'deleting',
      deleteAfter: new Date(now.getTime() + 30 * DAY).toISOString(),
    });
    // Again: nothing changes; meanwhile it refuses writes.
    await expect(
      deletions.request(id, { confirmSlug: 'acme' }),
    ).resolves.toMatchObject({ version: deleting.version });
    await expect(organizations.assertAcceptsWrites(id)).rejects.toMatchObject({
      code: 'ORGANIZATION_SUSPENDED',
    });

    const poller = moduleRef.get(OrganizationDeletionPoller);
    expect(await poller.tick(new Date(now.getTime() + 29 * DAY))).toBe(0);
    expect(await poller.tick(new Date(now.getTime() + 31 * DAY))).toBe(1);
    await expect(deletions.cancel(id)).rejects.toMatchObject({
      code: 'ORGANIZATION_DELETED',
    });

    const types = (await outboxEvents(moduleRef)).map((e) => e.eventType);
    expect(types).toEqual(
      expect.arrayContaining([
        'organization.deletion-requested',
        'organization.deleted',
      ]),
    );

    await purged(id, 'agora');
    let deletion = await deletions.deletion(id);
    expect(deletion).toMatchObject({ status: 'deleted', purgedAt: null });
    expect(deletion.services).toEqual([
      { service: 'agora', purgedAt: expect.any(String), deletedRows: 3 },
      { service: 'kerykes', purgedAt: null, deletedRows: null },
    ]);
    const db = moduleRef.get(DataSource);
    const count = async () =>
      Number(
        (
          await db.query(
            'SELECT count(*) AS n FROM departments WHERE organization_id = $1',
            [id],
          )
        )[0].n,
      );
    expect(await count()).toBe(1);

    await purged(id, 'kerykes');
    deletion = await deletions.deletion(id);
    expect(deletion.purgedAt).not.toBeNull();
    expect(await count()).toBe(0);
    // The tombstone: its ID and slug.
    await expect(organizations.findById(id)).resolves.toMatchObject({
      status: 'deleted',
      slug: 'acme',
      name: 'acme',
    });

    // 90 days on, the slug is free.
    await poller.tick(new Date(now.getTime() + 125 * DAY));
    await expect(
      organizations.create({ name: 'Acme', slug: 'acme' }),
    ).resolves.toBeDefined();
  });

  it('cancels during the grace period', async () => {
    const { id } = await organizations.create({ name: 'Acme', slug: 'acme' });
    await deletions.request(id, { confirmSlug: 'acme' });
    await expect(deletions.cancel(id)).resolves.toMatchObject({
      status: 'active',
      deleteAfter: null,
    });
    await expect(
      organizations.assertAcceptsWrites(id),
    ).resolves.toBeUndefined();
    expect((await outboxEvents(moduleRef)).at(-1)?.eventType).toBe(
      'organization.deletion-cancelled',
    );
    await expect(deletions.deletion(id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('is for people only', async () => {
    const { id } = await organizations.create({ name: 'Acme', slug: 'acme' });
    const robot = actingAs(
      moduleRef.get(OrganizationDeletionService),
      testPrincipal({
        subType: 'service_account',
        organizationRoles: ['owner'],
      }),
    );
    await expect(
      robot.request(id, { confirmSlug: 'acme' }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
