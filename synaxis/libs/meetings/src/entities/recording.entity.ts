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

/**
 * What a bot recorded of a call, one per medium (docs/synaxis.md,
 * Recordings): the provider's copy fetched once into Loculus (the
 * organization's own files, `fileId`), never its URL.
 */
@Entity({ name: 'recordings' })
@Index('ix_recordings_meeting', ['meetingId', 'createdAt'])
@Index('uq_recordings_bot_medium', ['botId', 'medium'], {
  unique: true,
  where: 'bot_id IS NOT NULL',
})
@Index('uq_recordings_room_channel', ['channelId'], {
  unique: true,
  where: 'egress_key IS NOT NULL',
})
@Index('ix_recordings_room_due', ['collectAfter'], {
  where: "egress_key IS NOT NULL AND status = 'processing'",
})
export class RecordingEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  meetingId: string;

  @ManyToOne(() => MeetingEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'meeting_id' })
  meeting?: Relation<MeetingEntity>;

  @Column({ type: 'uuid' })
  channelId: string;

  @Column({ type: 'uuid', nullable: true })
  botId: string | null;

  @Column({ type: 'text' })
  medium: 'audio' | 'video';

  @Column({ type: 'text', nullable: true })
  format: string | null;

  @Column({ type: 'text' })
  provider: string;

  @Column({ type: 'text' })
  status: ApiTypes.RecordingStatus;

  @Column({ type: 'text', nullable: true })
  failure: string | null;

  @Column({ type: 'uuid', nullable: true })
  fileId: string | null;

  @Column({
    type: 'bigint',
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | null) => (value === null ? null : Number(value)),
    },
  })
  sizeBytes: number | null;

  @Column({ type: 'text', nullable: true })
  sha256: string | null;

  /**
   * A room's recording (provider `livekit`): where egress writes it in the
   * staging bucket, its ID at LiveKit once started, and when the
   * `RoomRecorder` looks at it next (null: never again).
   */
  @Column({ type: 'text', nullable: true })
  egressKey: string | null;

  @Column({ type: 'text', nullable: true })
  egressId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  collectAfter: Date | null;

  @Column({ type: 'integer', default: 0 })
  collectAttempts: number;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'integer' })
  version: number;
}
