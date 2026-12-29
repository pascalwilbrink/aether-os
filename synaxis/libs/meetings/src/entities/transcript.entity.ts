import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryColumn,
  type Relation,
} from 'typeorm';

import { MeetingEntity } from './meeting.entity.js';
import { TranscriptSpeakerEntity } from './transcript-speaker.entity.js';

/**
 * A transcript of a call (docs/synaxis.md, Transcripts): a final one when
 * the bot's media arrives (the newest final one per channel `current`),
 * and a live one while the call runs (a bot's, one per bot), deleted once
 * the final one is kept.
 * Its speakers come with it; its segments are read in pages, never as a
 * relation.
 */
@Entity({ name: 'transcripts' })
@Index('ix_transcripts_meeting', ['meetingId', 'createdAt'])
@Index('uq_transcripts_current', ['channelId'], {
  unique: true,
  where: `kind = 'final' AND current`,
})
@Index('uq_transcripts_room_live', ['channelId'], {
  unique: true,
  where: `kind = 'live' AND bot_id IS NULL`,
})
@Index('uq_transcripts_bot', ['botId', 'kind'], {
  unique: true,
  where: 'bot_id IS NOT NULL',
})
export class TranscriptEntity {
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
  kind: 'live' | 'final';

  @Column({ type: 'text' })
  provider: string;

  @Column({ type: 'text', nullable: true })
  language: string | null;

  @Column({ type: 'text' })
  status: 'processing' | 'final' | 'failed';

  @Column({ type: 'boolean', default: false })
  current: boolean;

  @Column({ type: 'integer', default: 0 })
  segmentCount: number;

  /** The transcript as a JSON file in Loculus, what other services read. */
  @Column({ type: 'uuid', nullable: true })
  fileId: string | null;

  @OneToMany(() => TranscriptSpeakerEntity, (s) => s.transcript, {
    cascade: true,
  })
  speakers: Relation<TranscriptSpeakerEntity>[];

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'integer' })
  version: number;
}
