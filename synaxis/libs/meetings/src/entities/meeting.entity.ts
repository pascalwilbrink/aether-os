import {
  Column,
  Entity,
  Index,
  OneToMany,
  PrimaryColumn,
  type Relation,
} from 'typeorm';

import type { ApiTypes } from '@synaxis/core';

import type { MeetingStatus, Retention } from '../domain/index.js';
import { BotEntity } from './bot.entity.js';
import { MeetingChannelEntity } from './meeting-channel.entity.js';
import { MeetingParticipantEntity } from './meeting-participant.entity.js';

/**
 * A meeting (docs/synaxis.md, The meeting): a project's, or the
 * organization's outside any project (then perhaps a department's or a
 * team's), with its participants and channels, changed together.
 */
@Entity({ name: 'meetings' })
// A project's meetings (or the organization's: `scopeId` is the organization
// then), soonest first.
@Index('ix_meetings_scope', ['organizationId', 'scopeId', 'sortAt', 'id'])
// Idempotency-Key: one meeting per key in the organization.
@Index('ux_meetings_idempotency_key', ['organizationId', 'idempotencyKey'], {
  unique: true,
  where: '"idempotency_key" IS NOT NULL',
})
export class MeetingEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  /** Its project, or its organization when it has none: one filter for either. */
  @Column({ type: 'uuid' })
  scopeId: string;

  @Column({ type: 'uuid', nullable: true })
  departmentId: string | null;

  @Column({ type: 'uuid', nullable: true })
  teamId: string | null;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  purpose: string | null;

  @Column({ type: 'text' })
  status: MeetingStatus;

  @Column({ type: 'timestamptz', nullable: true })
  scheduledStart: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  scheduledEnd: Date | null;

  @Column({ type: 'text', nullable: true })
  timeZone: string | null;

  /** The scheduled start, or when it was created without one: the list's order. */
  @Column({ type: 'timestamptz' })
  sortAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  @Column({ type: 'text' })
  organizerId: string;

  @Column({ type: 'jsonb' })
  agenda: ApiTypes.AgendaItem[];

  @Column({ type: 'jsonb' })
  context: ApiTypes.ContextRef[];

  @Column({ type: 'text' })
  retention: Retention;

  @Column({ type: 'text', nullable: true })
  idempotencyKey: string | null;

  @OneToMany(() => MeetingParticipantEntity, (p) => p.meeting, {
    cascade: true,
  })
  participants: Relation<MeetingParticipantEntity>[];

  @OneToMany(() => MeetingChannelEntity, (c) => c.meeting, { cascade: true })
  channels: Relation<MeetingChannelEntity>[];

  /** The bots sent into its calls; written by the bots' own service only. */
  @OneToMany(() => BotEntity, (b) => b.meeting)
  bots: Relation<BotEntity>[];

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  /** Grows with every change; `If-Match` and events' `aggregateVersion`. */
  @Column({ type: 'integer' })
  version: number;
}
