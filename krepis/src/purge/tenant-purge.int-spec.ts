import 'reflect-metadata';

import { Injectable, type INestApplicationContext } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import { inject } from 'vitest';

import { postgresOptions } from '../database/postgres.js';
import { createTransactionalDataSource } from '../database/transactional.js';
import { EventInbox } from '../event/event-inbox.js';
import { EventsModule } from '../event/events.module.js';
import { InboxMessageEntity } from '../event/inbox-message.entity.js';
import { OnDomainEvent } from '../event/on-domain-event.js';
import { OutboxMessageEntity } from '../event/outbox-message.entity.js';
import {
  TENANT_PURGE,
  TENANT_PURGE_COMPLETED,
  TENANT_PURGE_SUBSCRIPTIONS,
  type TenantPurge,
} from './tenant-purge.js';
import { TenantPurgeModule } from './tenant-purge.module.js';

const ORG = '0193a1b2-c3d4-7e5f-8a9b-00000000000a';
const OTHER = '0193a1b2-c3d4-7e5f-8a9b-00000000000b';
const PROJECT = '0193a1b2-c3d4-7e5f-8a9b-00000000000c';

@Injectable()
class SecretsHook {
  readonly purged: TenantPurge[] = [];

  @OnDomainEvent(TENANT_PURGE)
  onPurge(tenant: TenantPurge): void {
    this.purged.push(tenant);
  }
}

describe('TenantPurgeModule (Postgres)', () => {
  let app: INestApplicationContext;
  let db: DataSource;

  beforeEach(async () => {
    app = await (
      await Test.createTestingModule({
        imports: [
          TypeOrmModule.forRootAsync({
            useFactory: () => ({
              ...postgresOptions({
                url: inject('databaseUrl'),
                entities: [OutboxMessageEntity, InboxMessageEntity],
              }),
              synchronize: true,
              dropSchema: true,
            }),
            dataSourceFactory: async (options) =>
              createTransactionalDataSource(options!),
          }),
          EventsModule.forRoot({
            service: 'test',
            publish: [TENANT_PURGE_COMPLETED],
            subscribe: { polis: [...TENANT_PURGE_SUBSCRIPTIONS] },
          }),
          TenantPurgeModule.forRoot({
            exclude: ['kept'],
            tableColumns: [
              { table: 'org_copies', column: 'id', tenant: 'organization' },
            ],
            references: [
              {
                child: 'events',
                childColumns: ['task_id'],
                parent: 'tasks',
                parentColumns: ['id'],
              },
            ],
          }),
        ],
        providers: [SecretsHook],
      }).compile()
    ).init();
    db = app.get(DataSource);
    await db.query(`
      DROP TABLE IF EXISTS steps, executions, tasks, kept, notes, org_copies, events;
      CREATE TABLE org_copies (id uuid PRIMARY KEY);
      CREATE TABLE events (id serial PRIMARY KEY, task_id uuid NOT NULL);
      CREATE TABLE tasks (id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid,
                          parent_id uuid REFERENCES tasks(id));
      CREATE TABLE executions (id uuid PRIMARY KEY, task_id uuid NOT NULL REFERENCES tasks(id));
      CREATE TABLE steps (id serial PRIMARY KEY, execution_id uuid NOT NULL REFERENCES executions(id));
      CREATE TABLE notes (id serial PRIMARY KEY, task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE);
      CREATE TABLE kept (id serial PRIMARY KEY, organization_id uuid NOT NULL);
    `);
    const task = (n: number) =>
      `0193a1b2-c3d4-7e5f-8a9b-1000000000${String(n).padStart(2, '0')}`;
    await db.query(
      `INSERT INTO tasks VALUES ($1, $4, $5, NULL), ($2, $4, $5, $1), ($3, $6, NULL, NULL)`,
      [task(1), task(2), task(3), ORG, PROJECT, OTHER],
    );
    await db.query(
      `INSERT INTO executions VALUES ($1, $1), ($2, $2), ($3, $3)`,
      [task(1), task(2), task(3)],
    );
    await db.query(`INSERT INTO steps (execution_id) VALUES ($1), ($2), ($3)`, [
      task(1),
      task(2),
      task(3),
    ]);
    await db.query(`INSERT INTO notes (task_id) VALUES ($1), ($2)`, [
      task(1),
      task(3),
    ]);
    await db.query(`INSERT INTO kept (organization_id) VALUES ($1)`, [ORG]);
    await db.query(`INSERT INTO org_copies VALUES ($1), ($2)`, [ORG, OTHER]);
    await db.query(`INSERT INTO events (task_id) VALUES ($1), ($2)`, [
      task(1),
      task(3),
    ]);
  });

  afterEach(async () => {
    await app?.close();
  });

  const count = async (table: string) =>
    Number((await db.query(`SELECT count(*) AS n FROM ${table}`))[0].n);

  it("purges an organization's rows and what hangs off them, once Polis deletes it", async () => {
    const event = {
      eventId: '0193a1b2-c3d4-7e5f-8a9b-200000000001',
      eventType: 'organization.deleted',
      schemaVersion: 1,
      occurredAt: new Date(),
      organizationId: ORG,
      projectId: null,
      aggregateId: ORG,
      aggregateVersion: 3,
      actor: null,
      payload: { organizationId: ORG },
    };
    await app.get(EventInbox).receive('polis', event as never);

    expect(await count('tasks')).toBe(1);
    expect(await count('executions')).toBe(1);
    expect(await count('steps')).toBe(1);
    expect(await count('notes')).toBe(1);
    expect(await count('kept')).toBe(1);
    expect(await count('org_copies')).toBe(1);
    expect(await count('events')).toBe(1);
    expect(app.get(SecretsHook).purged).toEqual([
      { organizationId: ORG, projectId: null },
    ]);
    const outbox = await db.getRepository(OutboxMessageEntity).find();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({
      exchange: 'test.events',
      routingKey: 'tenant-purge.completed',
      message: {
        organizationId: ORG,
        payload: {
          organizationId: ORG,
          projectId: null,
          service: 'test',
          deletedRows: 8,
        },
      },
    });

    // A redelivery is skipped; a purge run again finds nothing.
    expect(await app.get(EventInbox).receive('polis', event as never)).toBe(
      false,
    );
    const { TenantPurger } = await import('./tenant-purger.js');
    expect(
      await runInTransaction(() =>
        app.get(TenantPurger).purge({ organizationId: ORG, projectId: null }),
      ),
    ).toBe(0);
  });

  it("purges one project's rows", async () => {
    await app.get(EventInbox).receive('polis', {
      eventId: '0193a1b2-c3d4-7e5f-8a9b-200000000002',
      eventType: 'project.deleted',
      schemaVersion: 1,
      occurredAt: new Date(),
      organizationId: ORG,
      projectId: PROJECT,
      aggregateId: PROJECT,
      aggregateVersion: 2,
      actor: null,
      payload: { projectId: PROJECT },
    } as never);

    // The project's task and its subtask go (one statement, so the
    // subtask's reference is no obstacle), with their executions and steps.
    expect(await count('tasks')).toBe(1);
    expect(await count('executions')).toBe(1);
    const [completed] = await db.getRepository(OutboxMessageEntity).find();
    expect(completed.message).toMatchObject({
      projectId: PROJECT,
      payload: { organizationId: ORG, projectId: PROJECT },
    });
  });
});
