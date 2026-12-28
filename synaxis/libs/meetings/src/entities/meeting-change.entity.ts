import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

import type { ApiTypes } from '@synaxis/core';

/**
 * A meeting as it was after a change, for its stream (docs/synaxis.md,
 * Real-time): written in the change's transaction, read by every instance's
 * poller in ID order, deleted after `MEETING_CHANGES_RETENTION_HOURS`.
 */
@Entity({ name: 'meeting_changes' })
@Index('ix_meeting_changes_meeting', ['meetingId', 'id'])
@Index('ix_meeting_changes_at', ['at'])
export class MeetingChangeEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ type: 'uuid' })
  meetingId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  @Column({ type: 'jsonb' })
  meeting: ApiTypes.Meeting;

  @Column({ type: 'timestamptz' })
  at: Date;
}
