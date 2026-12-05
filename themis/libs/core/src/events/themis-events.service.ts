import { Injectable } from '@nestjs/common';

import { DomainEvents, type DomainEvent } from '@aether-os/krepis';

import type { ThemisEventPayloads, ThemisEventType } from './themis-events.js';

export interface ThemisEvent<T extends ThemisEventType> {
  eventType: T;
  aggregateId: string;
  aggregateVersion: number;
  organizationId: string;
  projectId?: string | null;
  payload: ThemisEventPayloads[T];
}

/**
 * Krepis's `DomainEvents`, typed with Themis's event catalogue, so a service
 * can't emit an unknown event type or the wrong payload. Call it inside the
 * transaction of the change (the event goes to the outbox with it).
 */
@Injectable()
export class ThemisEvents {
  constructor(private readonly events: DomainEvents) {}

  emit<T extends ThemisEventType>(
    event: ThemisEvent<T>,
  ): Promise<DomainEvent<ThemisEventPayloads[T]>> {
    return this.events.emit(event);
  }
}
