import { Injectable } from '@nestjs/common';

import {
  DomainEvents,
  type DomainEvent,
  type NewCommand,
} from '@aether-os/krepis';

import type {
  KriterionEventPayloads,
  KriterionEventType,
} from './kriterion-events.js';

export interface KriterionEvent<T extends KriterionEventType> {
  eventType: T;
  aggregateId: string;
  aggregateVersion: number;
  organizationId: string;
  projectId?: string | null;
  payload: KriterionEventPayloads[T];
}

/**
 * Krepis's `DomainEvents`, typed with Kriterion's event catalogue, so a service
 * can't emit an unknown event type or the wrong payload. Call it inside the
 * transaction of the change (the event goes to the outbox with it).
 */
@Injectable()
export class KriterionEvents {
  constructor(private readonly events: DomainEvents) {}

  emit<T extends KriterionEventType>(
    event: KriterionEvent<T>,
  ): Promise<DomainEvent<KriterionEventPayloads[T]>> {
    return this.events.emit(event);
  }

  /**
   * Sends a command to another service (`task.create` to Hephaestus, for
   * evaluations) through the outbox, in the caller's transaction; the
   * `eventId` is its idempotency key.
   */
  send<T>(
    receiver: 'hephaestus',
    command: NewCommand<T>,
  ): Promise<DomainEvent<T>> {
    return this.events.send<T>(receiver, command);
  }
}
