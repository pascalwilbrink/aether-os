import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import { Injectable, type INestApplicationContext } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import amqp from 'amqplib';
import {
  Column,
  DataSource,
  Entity,
  PrimaryColumn,
  type Repository,
} from 'typeorm';
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace';
import { v7 as uuidv7 } from 'uuid';
import { inject } from 'vitest';

import { postgresOptions } from '../database/postgres.js';
import { createTransactionalDataSource } from '../database/transactional.js';
import { currentTraceContext } from '../telemetry/trace-context.js';
import type { DomainEvent } from './domain-event.js';
import { EventConsumer } from './event-consumer.js';
import { EVENT_RECEIVED, type ReceivedEvent } from './event-inbox.js';
import { EventsModule } from './events.module.js';
import { InboxMessageEntity } from './inbox-message.entity.js';
import { InboxPruner } from './inbox-pruner.js';
import { OnDomainEvent } from './on-domain-event.js';
import { OutboxMessageEntity } from './outbox-message.entity.js';

@Entity({ name: 'seen_things' })
class SeenThingEntity {
  @PrimaryColumn({ type: 'uuid' })
  eventId: string;

  @Column({ type: 'text' })
  name: string;
}

const failures = { remaining: 0 };

/** Every consumed event, whatever its type (the `'#'` subscription's handler). */
@Injectable()
class EveryEventHandler {
  readonly received: string[] = [];

  @OnDomainEvent(EVENT_RECEIVED)
  onReceived({ source, event }: ReceivedEvent): void {
    this.received.push(`${source}:${event.eventType}`);
  }
}

@Injectable()
class ThingHandlers {
  readonly traces: (string | null)[] = [];
  commands = 0;

  constructor(
    @InjectRepository(SeenThingEntity)
    private readonly seen: Repository<SeenThingEntity>,
  ) {}

  @OnDomainEvent('commands.thing.do')
  async onDo(event: DomainEvent<{ name: string }>): Promise<void> {
    // Idempotent on the command's ID, as a command handler must be.
    await this.seen
      .createQueryBuilder()
      .insert()
      .values({ eventId: event.eventId, name: `command:${event.payload.name}` })
      .orIgnore()
      .execute();
    this.commands++;
  }

  @OnDomainEvent('producer.thing.created')
  async onCreated(event: DomainEvent<{ name: string }>): Promise<void> {
    this.traces.push(currentTraceContext()?.traceparent ?? null);
    await this.seen.insert({
      eventId: event.eventId,
      name: event.payload.name,
    });
    if (failures.remaining > 0) {
      failures.remaining--;
      throw new Error('handler failed');
    }
  }
}

describe('Event consumer (Postgres + RabbitMQ)', () => {
  let app: INestApplicationContext;
  let handlers: ThingHandlers;
  let connection: amqp.ChannelModel;
  let channel: amqp.Channel;
  let queue: string;
  let service: string;

  beforeEach(async () => {
    failures.remaining = 0;
    // A fresh consumer (and so fresh queues) per test.
    service = `consumer-${randomUUID().slice(0, 8)}`;
    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRootAsync({
          useFactory: () => ({
            ...postgresOptions({
              url: inject('databaseUrl'),
              entities: [
                SeenThingEntity,
                InboxMessageEntity,
                OutboxMessageEntity,
              ],
            }),
            synchronize: true,
            dropSchema: true,
          }),
          dataSourceFactory: async (options) =>
            createTransactionalDataSource(options!),
        }),
        TypeOrmModule.forFeature([SeenThingEntity]),
        EventsModule.forRoot({
          service,
          publish: [],
          subscribe: { producer: ['thing.created'], everything: ['#'] },
          commands: ['thing.do'],
          rabbitmq: {
            useFactory: () => ({
              url: inject('rabbitmqUrl'),
              relayIntervalMs: 0,
              maxAttempts: 3,
              retryDelayMs: 50,
            }),
          },
        }),
      ],
      providers: [ThingHandlers, EveryEventHandler],
    }).compile();
    app = await moduleRef.init();
    handlers = app.get(ThingHandlers);
    const consumer = app.get(EventConsumer);
    await consumer.ready();
    queue = consumer.queueFor('producer');

    connection = await amqp.connect(inject('rabbitmqUrl'));
    channel = await connection.createChannel();
  });

  afterEach(async () => {
    await connection.close();
    await app.close();
  });

  function event(eventId = uuidv7()): DomainEvent<{ name: string }> {
    return {
      eventId,
      eventType: 'thing.created',
      schemaVersion: 1,
      aggregateId: randomUUID(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: randomUUID(),
      projectId: null,
      actor: null,
      payload: { name: 'one' },
    };
  }

  function publish(body: unknown, headers: Record<string, string> = {}) {
    channel.publish(
      'producer.events',
      'thing.created',
      Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
      { persistent: true, contentType: 'application/json', headers },
    );
  }

  async function seenCount(): Promise<number> {
    const [{ count }] = await app
      .get(DataSource)
      .query('SELECT count(*)::int AS count FROM seen_things');
    return count;
  }

  async function waitFor(check: () => Promise<boolean>, timeoutMs = 10_000) {
    const deadline = Date.now() + timeoutMs;
    while (!(await check())) {
      if (Date.now() > deadline) {
        throw new Error('Timed out');
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  async function queueDepth(name: string): Promise<number> {
    return (await channel.checkQueue(name)).messageCount;
  }

  it('handles each event once, even when delivered twice', async () => {
    const e = event();
    publish(e);
    publish(e);
    publish(event());

    await waitFor(async () => (await seenCount()) === 2);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await seenCount()).toBe(2);
    const [{ count }] = await app
      .get(DataSource)
      .query('SELECT count(*)::int AS count FROM inbox');
    expect(count).toBe(2);
  });

  it("hands every copy of a command sent to the service's own exchange to its handler", async () => {
    const command = { ...event(), eventType: 'thing.do' };
    for (const body of [command, command]) {
      channel.publish(
        `${service}.commands`,
        'thing.do',
        Buffer.from(JSON.stringify(body)),
        { persistent: true, contentType: 'application/json' },
      );
    }

    await waitFor(async () => handlers.commands === 2);
    const rows: { name: string }[] = await app
      .get(DataSource)
      .query('SELECT name FROM seen_things');
    expect(rows).toEqual([{ name: 'command:one' }]);
    expect(app.get(EventConsumer).commandQueue()).toBe(`${service}.commands`);
  });

  it("takes every event of a producer subscribed to '#', and emits each consumed event once more for handlers of every event", async () => {
    for (const type of ['anything.happened', 'something.else']) {
      channel.publish(
        'everything.events',
        type,
        Buffer.from(JSON.stringify({ ...event(), eventType: type })),
        { persistent: true, contentType: 'application/json' },
      );
    }
    publish(event());
    channel.publish(
      `${service}.commands`,
      'thing.do',
      Buffer.from(JSON.stringify({ ...event(), eventType: 'thing.do' })),
      { persistent: true, contentType: 'application/json' },
    );

    const every = app.get(EveryEventHandler);
    await waitFor(
      async () => every.received.length === 3 && handlers.commands === 1,
    );
    expect(every.received.sort()).toEqual([
      'everything:anything.happened',
      'everything:something.else',
      'producer:thing.created',
    ]);
  });

  it('restores the trace context for the handlers', async () => {
    const traceparent =
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    publish(event(), { traceparent });

    await waitFor(async () => handlers.traces.length === 1);
    expect(handlers.traces).toEqual([traceparent]);
  });

  it('handles an event in a consumer span of the trace that emitted it', async () => {
    const exporter = new InMemorySpanExporter();
    const manager = new AsyncLocalStorageContextManager().enable();
    context.setGlobalContextManager(manager);
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());
    trace.setGlobalTracerProvider(
      new TracerProvider({
        spanProcessors: [new SimpleSpanProcessor({ exporter })],
      }),
    );
    try {
      const traceparent =
        '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
      const e = event();
      publish(e, { traceparent });

      await waitFor(async () => exporter.getFinishedSpans().length === 1);
      const [span] = exporter.getFinishedSpans();
      expect(span.name).toBe(`${queue} process`);
      expect(span.spanContext().traceId).toBe(
        '4bf92f3577b34da6a3ce929d0e0e4736',
      );
      expect(span.parentSpanContext?.spanId).toBe('00f067aa0ba902b7');
      expect(span.attributes).toMatchObject({
        'messaging.system': 'rabbitmq',
        'messaging.message.id': e.eventId,
        'aether.event.type': e.eventType,
      });
      // The handlers pass on the consumer span, not the publisher's.
      expect(handlers.traces).toEqual([
        `00-4bf92f3577b34da6a3ce929d0e0e4736-${span.spanContext().spanId}-01`,
      ]);
    } finally {
      trace.disable();
      propagation.disable();
      context.disable();
      manager.disable();
    }
  });

  it('retries a failing event with backoff, rolling back each failure', async () => {
    failures.remaining = 2;
    publish(event());

    // Two failures (each rolled back), then the third delivery succeeds.
    await waitFor(async () => (await seenCount()) === 1);
    expect(handlers.traces).toHaveLength(3);
    expect(await queueDepth(`${queue}.dead`)).toBe(0);
  });

  it('dead-letters an event that keeps failing', async () => {
    failures.remaining = 100;
    const e = event();
    publish(e);

    await waitFor(async () => (await queueDepth(`${queue}.dead`)) === 1);
    expect(handlers.traces).toHaveLength(3); // maxAttempts
    expect(await seenCount()).toBe(0);

    const dead = await channel.get(`${queue}.dead`, { noAck: true });
    expect(dead && JSON.parse(dead.content.toString()).eventId).toBe(e.eventId);
    expect(dead && dead.properties.headers).toMatchObject({
      'x-attempt': 3,
      'x-last-error': 'handler failed',
    });
  });

  it('prunes inbox rows past the retention period, in batches', async () => {
    const dataSource = app.get(DataSource);
    const day = 24 * 60 * 60 * 1000;
    const now = Date.now();
    // 2,500 old enough to go (more than one batch), 3 to keep.
    await dataSource.query(
      `INSERT INTO inbox (event_id, source, event_type, received_at)
       SELECT gen_random_uuid(), 'producer', 'thing.created',
              $1::timestamptz - (n || ' seconds')::interval
       FROM generate_series(1, 2500) AS n`,
      [new Date(now - 31 * day)],
    );
    await dataSource.query(
      `INSERT INTO inbox (event_id, source, event_type, received_at)
       SELECT gen_random_uuid(), 'producer', 'thing.created', $1
       FROM generate_series(1, 3)`,
      [new Date(now - 29 * day)],
    );

    expect(await app.get(InboxPruner).prune(new Date(now))).toBe(2500);
    const [{ count }] = await dataSource.query(
      'SELECT count(*)::int AS count FROM inbox',
    );
    expect(count).toBe(3);
  });

  it('dead-letters a message that is not an event, without retrying', async () => {
    publish('not json');
    publish({ eventType: 'thing.created' });

    await waitFor(async () => (await queueDepth(`${queue}.dead`)) === 2);
    expect(handlers.traces).toHaveLength(0);
  });
});
