import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { AuditActorType, AuditServiceName } from './audit-services.js';

/**
 * One event an organization's change published (`../../../docs/audit.md`):
 * append-only, its ID the event's `eventId`, kept until its retention.
 */
@Entity('audit_entries')
@Index('ix_audit_entries_organization_occurred', [
  'organizationId',
  'occurredAt',
  'id',
])
@Index('ix_audit_entries_organization_aggregate', [
  'organizationId',
  'aggregateId',
])
@Index('ix_audit_entries_occurred', ['occurredAt'])
export class AuditEntryEntity {
  /** The event's `eventId`. */
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column('uuid', { nullable: true })
  projectId: string | null;

  /** The service that published it (its exchange, `<service>.events`). */
  @Column('text')
  service: AuditServiceName;

  @Column('text')
  eventType: string;

  @Column('integer')
  schemaVersion: number;

  @Column('text')
  aggregateId: string;

  @Column('integer')
  aggregateVersion: number;

  /** The actor's `sub`; null for a change no principal made. */
  @Column('text', { nullable: true })
  actorSub: string | null;

  @Column('text', { nullable: true })
  actorType: AuditActorType | null;

  /** `act.sub`: whom the actor acted for. */
  @Column('text', { nullable: true })
  actorActedFor: string | null;

  @Column('timestamptz')
  occurredAt: Date;

  @Column('timestamptz')
  recordedAt: Date;

  @Column('jsonb')
  payload: Record<string, unknown>;

  @Column('boolean')
  payloadTruncated: boolean;
}
