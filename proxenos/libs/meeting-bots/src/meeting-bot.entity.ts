import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A Recall.ai bot Synaxis sent (`botId`, Synaxis's ID), as Recall last
 * reported it; `version` orders its `meeting-bot.*` events.
 */
@Entity({ name: 'meeting_bots' })
@Index('uq_meeting_bots_bot_id', ['botId'], { unique: true })
@Index('uq_meeting_bots_provider_bot_id', ['provider', 'providerBotId'], {
  unique: true,
})
@Check(
  'ck_meeting_bots_status',
  `status IN ('requested', 'joining', 'waiting_room', 'in_call', 'call_ended', 'done', 'failed')`,
)
export class MeetingBotEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  botId: string;

  @Column({ type: 'uuid' })
  meetingId: string;

  @Column({ type: 'text' })
  provider: 'recall';

  @Column({ type: 'text' })
  providerBotId: string;

  @Column({ type: 'text' })
  status:
    | 'requested'
    | 'joining'
    | 'waiting_room'
    | 'in_call'
    | 'call_ended'
    | 'done'
    | 'failed';

  @Column({ type: 'text', nullable: true })
  code: string | null;

  @Column({ type: 'text', nullable: true })
  subCode: string | null;

  @Column({ type: 'timestamptz' })
  statusAt: Date;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'integer' })
  version: number;
}
