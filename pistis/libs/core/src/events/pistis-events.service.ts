import { Injectable } from '@nestjs/common';

import {
  DomainEvents,
  type DomainEvent,
  type EventActor,
} from '@aether-os/krepis';

import type { PistisEventPayloads, PistisEventType } from './pistis-events.js';

/**
 * A Pistis event. User events concern no organization (users are
 * platform-wide); organization events (service accounts, API keys,
 * sign-ins) carry theirs, for its audit log (../docs/audit.md).
 */
export interface PistisEvent<T extends PistisEventType> {
  eventType: T;
  aggregateId: string;
  aggregateVersion: number;
  payload: PistisEventPayloads[T];
  /** The organization, for organization events; null otherwise. */
  organizationId?: string | null;
  /** Who did it, when it isn't the request's principal (a sign-in). */
  actor?: EventActor | null;
}

/**
 * Krepis's `DomainEvents`, typed with Pistis's event catalogue, so a service
 * can't emit an unknown event type or the wrong payload. Call it inside the
 * transaction of the change (the event goes to the outbox with it).
 */
@Injectable()
export class PistisEvents {
  constructor(private readonly events: DomainEvents) {}

  emit<T extends PistisEventType>(
    event: PistisEvent<T>,
  ): Promise<DomainEvent<PistisEventPayloads[T]>> {
    // projectId stays null (Krepis's default), organizationId too unless set,
    // and the actor is the request's principal unless set.
    return this.events.emit(event);
  }
}
