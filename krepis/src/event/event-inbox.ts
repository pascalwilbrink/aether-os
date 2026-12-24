import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';

import type { DomainEvent } from './domain-event.js';
import { COMMANDS_SOURCE } from './events.options.js';
import { InboxMessageEntity } from './inbox-message.entity.js';

/**
 * The local event every consumed event is also emitted as, after its own
 * `<source>.<eventType>`, with `{ source, event }`: for a service that
 * records every event it receives whatever its type (Mnemon's audit log,
 * subscribed to `'#'`). Emitted only when something listens, in the same
 * transaction; never for commands.
 */
export const EVENT_RECEIVED = 'krepis.event-received';

/** What `EVENT_RECEIVED` handlers get: the producing service and the event. */
export interface ReceivedEvent {
  source: string;
  event: DomainEvent;
}

/**
 * Receives an event from another service, exactly once per `eventId`: in
 * one transaction it records the event in the inbox and emits it locally as
 * `<source>.<eventType>`, awaiting the handlers. A redelivered event is
 * skipped; a failing handler rolls everything back, so the event can be
 * retried. Commands (`source` `commands`) are handed to their handlers
 * every time, since they answer a repeat with the same outcome (their
 * `eventId` is the idempotency key). The RabbitMQ consumer calls it; tests
 * can too.
 */
@Injectable()
export class EventInbox {
  constructor(
    @InjectRepository(InboxMessageEntity)
    private readonly inbox: Repository<InboxMessageEntity>,
    private readonly emitter: EventEmitter2,
  ) {}

  /** Returns false for an event or command that was received before. */
  @Transactional()
  async receive(source: string, event: DomainEvent): Promise<boolean> {
    const inserted: unknown[] = (
      await this.inbox
        .createQueryBuilder()
        .insert()
        .values({
          eventId: event.eventId,
          source,
          eventType: event.eventType,
          receivedAt: new Date(),
        })
        .orIgnore()
        .returning('event_id')
        .execute()
    ).raw;
    const seen = inserted.length === 0;
    if (seen && source !== COMMANDS_SOURCE) {
      return false;
    }

    await this.emitter.emitAsync(`${source}.${event.eventType}`, event);
    if (
      source !== COMMANDS_SOURCE &&
      this.emitter.hasListeners(EVENT_RECEIVED)
    ) {
      const received: ReceivedEvent = { source, event };
      await this.emitter.emitAsync(EVENT_RECEIVED, received);
    }

    return !seen;
  }
}
