import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';

import type { ApiTypes } from '@synaxis/core';

import { MeetingEntity } from './meeting.entity.js';

/** Someone or something taking part in a meeting (docs/synaxis.md, Participants). */
@Entity({ name: 'meeting_participants' })
@Index('ix_meeting_participants_meeting', ['meetingId', 'id'])
// "My meetings", later.
@Index('ix_meeting_participants_subject', ['subject'])
export class MeetingParticipantEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  meetingId: string;

  @ManyToOne(() => MeetingEntity, (m) => m.participants, {
    onDelete: 'CASCADE',
    orphanedRowAction: 'delete',
  })
  @JoinColumn({ name: 'meeting_id' })
  meeting?: Relation<MeetingEntity>;

  @Column({ type: 'text' })
  kind: ApiTypes.ParticipantKind;

  @Column({ type: 'uuid', nullable: true })
  personId: string | null;

  /** A person's Pistis `sub`, once linked. */
  @Column({ type: 'text', nullable: true })
  subject: string | null;

  @Column({ type: 'text' })
  displayName: string;

  @Column({ type: 'text', nullable: true })
  email: string | null;

  @Column({ type: 'uuid', nullable: true })
  agentId: string | null;

  @Column({ type: 'uuid', nullable: true })
  councilId: string | null;

  @Column({ type: 'text' })
  role: ApiTypes.ParticipantRole;

  @Column({ type: 'text' })
  status: ApiTypes.ParticipantStatus;

  @Column({ type: 'timestamptz', nullable: true })
  firstJoinedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastLeftAt: Date | null;
}
