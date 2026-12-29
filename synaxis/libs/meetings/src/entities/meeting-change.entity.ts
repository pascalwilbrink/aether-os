import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

import type { ApiTypes } from '@synaxis/core';

/**
 * A meeting as it was after a change, or a live transcript's new segments,
 * for its stream (docs/synaxis.md, Real-time): written in the change's
 * transaction, read by every instance's poller in ID order, deleted after
 * `MEETING_CHANGES_RETENTION_HOURS`.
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

  @Column({ type: 'text', default: 'meeting' })
  kind: 'meeting' | 'segments';

  /** The meeting as it is after the change (`kind: meeting`). */
  @Column({ type: 'jsonb', nullable: true })
  meeting: ApiTypes.Meeting | null;

  /** A live transcript's new segments (`kind: segments`). */
  @Column({ type: 'jsonb', nullable: true })
  segments: ApiTypes.LiveSegments | null;

  @Column({ type: 'timestamptz' })
  at: Date;
}
