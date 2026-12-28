import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';

import { MeetingEntity } from './meeting.entity.js';

/** Someone joining or leaving a call, as a bot saw it. */
@Entity({ name: 'attendance' })
@Index('ix_attendance_meeting', ['meetingId', 'at', 'id'])
export class AttendanceEntity {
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

  /** The participant it was matched to (by email address only). */
  @Column({ type: 'uuid', nullable: true })
  participantId: string | null;

  @Column({ type: 'text' })
  speakerKey: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  action: 'joined' | 'left';

  @Column({ type: 'timestamptz' })
  at: Date;
}
