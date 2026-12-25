import { Injectable } from '@nestjs/common';

import { DomainEvents, type DomainEvent } from '@aether-os/krepis';

import type {
  ArcheionEventPayloads,
  ArcheionEventType,
} from './archeion-events.js';

export interface ArcheionEvent<T extends ArcheionEventType> {
  eventType: T;
  aggregateId: string;
  aggregateVersion: number;
  organizationId: string;
  projectId?: string | null;
  payload: ArcheionEventPayloads[T];
}

/**
 * Krepis's `DomainEvents`, typed with Archeion's event catalogue, so a service
 * can't emit an unknown event type or the wrong payload. Call it inside the
 * transaction of the change (the event goes to the outbox with it).
 */
@Injectable()
export class ArcheionEvents {
  constructor(private readonly events: DomainEvents) {}

  emit<T extends ArcheionEventType>(
    event: ArcheionEvent<T>,
  ): Promise<DomainEvent<ArcheionEventPayloads[T]>> {
    return this.events.emit(event);
  }
}
