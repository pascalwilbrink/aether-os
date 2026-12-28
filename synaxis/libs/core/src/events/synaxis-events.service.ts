import { Injectable } from '@nestjs/common';

import { DomainEvents, type DomainEvent } from '@aether-os/krepis';

import type {
  SynaxisEventPayloads,
  SynaxisEventType,
} from './synaxis-events.js';

export interface SynaxisEvent<T extends SynaxisEventType> {
  eventType: T;
  aggregateId: string;
  aggregateVersion: number;
  organizationId: string;
  projectId?: string | null;
  payload: SynaxisEventPayloads[T];
}

/**
 * Krepis's `DomainEvents`, typed with Synaxis's event catalogue, so a service
 * can't emit an unknown event type or the wrong payload. Call it inside the
 * transaction of the change (the event goes to the outbox with it).
 */
@Injectable()
export class SynaxisEvents {
  constructor(private readonly events: DomainEvents) {}

  emit<T extends SynaxisEventType>(
    event: SynaxisEvent<T>,
  ): Promise<DomainEvent<SynaxisEventPayloads[T]>> {
    return this.events.emit(event);
  }
}
