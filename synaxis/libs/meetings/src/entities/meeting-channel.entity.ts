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

import type { CallPlatform } from '../domain/index.js';
import { MeetingEntity } from './meeting.entity.js';

/** Where a meeting's talk happens (docs/synaxis.md, Channels). */
@Entity({ name: 'meeting_channels' })
@Index('ix_meeting_channels_meeting', ['meetingId', 'id'])
@Index('ix_meeting_channels_transcribe', ['transcribeAfter'], {
  where: `medium = 'aether_room'`,
})
export class MeetingChannelEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  meetingId: string;

  @ManyToOne(() => MeetingEntity, (m) => m.channels, {
    onDelete: 'CASCADE',
    orphanedRowAction: 'delete',
  })
  @JoinColumn({ name: 'meeting_id' })
  meeting?: Relation<MeetingEntity>;

  @Column({ type: 'text' })
  medium: ApiTypes.ChannelMedium;

  @Column({ type: 'text' })
  status: ApiTypes.ChannelStatus;

  @Column({ type: 'text', nullable: true })
  url: string | null;

  @Column({ type: 'text', nullable: true })
  platform: CallPlatform | null;

  /** A Hephaestus session (an `aether_text` channel, step 3). */
  @Column({ type: 'uuid', nullable: true })
  sessionId: string | null;

  /** Who opened an `aether_text` channel's session (their `sub`). */
  @Column({ type: 'text', nullable: true })
  startedBy: string | null;

  /** An `aether_room` channel's room on the provider, once it's open. */
  @Column({ type: 'text', nullable: true })
  roomName: string | null;

  /** The council version an `aether_text` channel's session pinned. */
  @Column({ type: 'uuid', nullable: true })
  councilVersionId: string | null;

  /**
   * An `aether_room` channel's current transcription by Echo
   * (docs/synaxis.md, Live transcripts and rooms): its ID (segments for
   * another are refused), when it's next looked at (its lease running out,
   * a retry, or stopping it once the room closed; null when nothing's due),
   * and the asks that failed in a row.
   */
  @Column({ type: 'uuid', nullable: true })
  transcriptionId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  transcribeAfter: Date | null;

  @Column({ type: 'integer', default: 0 })
  transcribeAttempts: number;

  /**
   * An ended channel's transcript (an `aether_text` channel's conversation,
   * an `aether_room` channel's live segments): when it became the
   * channel's transcript (or was given up), how many tries, and not before
   * when the next.
   */
  @Column({ type: 'timestamptz', nullable: true })
  collectedAt: Date | null;

  @Column({ type: 'integer', default: 0 })
  collectAttempts: number;

  @Column({ type: 'timestamptz', nullable: true })
  collectAfter: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;
}
