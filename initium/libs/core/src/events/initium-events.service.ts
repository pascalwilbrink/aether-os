import { Injectable } from '@nestjs/common';

import { DomainEvents, type DomainEvent } from '@aether-os/krepis';

import type {
  InitiumEventPayloads,
  InitiumEventType,
} from './initium-events.js';

export interface InitiumEvent<T extends InitiumEventType> {
  eventType: T;
  aggregateId: string;
  aggregateVersion: number;
  organizationId: string | null;
  payload: InitiumEventPayloads[T];
}

/**
 * Krepis's `DomainEvents`, typed with Initium's event catalogue, so a service
 * can't emit an unknown event type or the wrong payload. Call it inside the
 * transaction of the change (the event goes to the outbox with it).
 */
@Injectable()
export class InitiumEvents {
  constructor(private readonly events: DomainEvents) {}

  emit<T extends InitiumEventType>(
    event: InitiumEvent<T>,
  ): Promise<DomainEvent<InitiumEventPayloads[T]>> {
    return this.events.emit(event);
  }
}
