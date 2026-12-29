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

/** Whether a bot's media still has to be fetched into Loculus. */
export type BotMediaStatus =
  'none' | 'pending' | 'collecting' | 'collected' | 'failed';

/**
 * A bot sent into one of a meeting's calls (docs/synaxis.md, Bots): its
 * dispatch, its status as the provider reports it, and fetching what it
 * recorded once it's done. `nextAttemptAt` is when the dispatcher looks at
 * it next (dispatching, a timeout, a retry); `mediaStatus` and
 * `nextMediaAt` the same for its media.
 */
@Entity({ name: 'bots' })
@Index('ix_bots_meeting', ['meetingId', 'createdAt'])
@Index('uq_bots_idempotency', ['organizationId', 'idempotencyKey'], {
  unique: true,
})
@Index('uq_bots_provider', ['provider', 'providerBotId'], {
  unique: true,
  where: 'provider_bot_id IS NOT NULL',
})
@Index('uq_bots_notes_per_channel', ['channelId'], {
  unique: true,
  where: `purpose = 'notes' AND status IN ('requested', 'dispatching', 'joining', 'waiting_room', 'in_call')`,
})
@Index('ix_bots_due', ['nextAttemptAt'], {
  where: `status IN ('requested', 'dispatching', 'joining', 'waiting_room', 'in_call')`,
})
@Index('ix_bots_media_due', ['nextMediaAt'], {
  where: `media_status IN ('pending', 'collecting')`,
})
export class BotEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  meetingId: string;

  @ManyToOne(() => MeetingEntity, (m) => m.bots, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'meeting_id' })
  meeting?: Relation<MeetingEntity>;

  @Column({ type: 'uuid' })
  channelId: string;

  @Column({ type: 'text' })
  purpose: 'notes';

  @Column({ type: 'text', array: true })
  capabilities: ApiTypes.BotCapability[];

  @Column({ type: 'text' })
  displayName: string;

  @Column({ type: 'text', nullable: true })
  provider: 'recall' | null;

  @Column({ type: 'text', nullable: true })
  providerBotId: string | null;

  @Column({ type: 'text' })
  status: ApiTypes.BotStatus;

  @Column({ type: 'jsonb', nullable: true })
  failure: { reason: ApiTypes.BotFailureReason; detail: string | null } | null;

  @Column({ type: 'timestamptz' })
  statusSince: Date;

  @Column({ type: 'timestamptz', nullable: true })
  nextAttemptAt: Date | null;

  @Column({ type: 'integer', default: 0 })
  attempts: number;

  /** Until when dispatching is retried before the bot fails. */
  @Column({ type: 'timestamptz' })
  dispatchDeadline: Date;

  /** The provider was asked once about a bot whose status didn't move. */
  @Column({ type: 'boolean', default: false })
  statusChecked: boolean;

  /** When the bot was told to leave (the meeting ended, or by hand). */
  @Column({ type: 'timestamptz', nullable: true })
  leaveRequestedAt: Date | null;

  /** When the provider was told to make it leave. */
  @Column({ type: 'timestamptz', nullable: true })
  leaveSentAt: Date | null;

  @Column({ type: 'text', default: 'none' })
  mediaStatus: BotMediaStatus;

  @Column({ type: 'timestamptz', nullable: true })
  nextMediaAt: Date | null;

  @Column({ type: 'integer', default: 0 })
  mediaAttempts: number;

  @Column({ type: 'text' })
  idempotencyKey: string;

  /**
   * A bot with `live_transcript`: the token in the address its provider
   * sends the live transcript to (docs/synaxis.md, Live transcripts and
   * rooms), the same on every dispatch, so a retried one points at the
   * same address.
   */
  @Column({ type: 'text', nullable: true })
  liveToken: string | null;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'integer' })
  version: number;
}
