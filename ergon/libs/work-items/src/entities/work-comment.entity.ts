import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@ergon/core';

/**
 * A comment on a work item (ergon/CLAUDE.md, WorkComment), by a person or an
 * agent. Edits keep the earlier text as a revision; a deleted comment stays
 * as a tombstone with its text, and its revisions, erased.
 */
@Entity({ name: 'work_comments' })
// A work item's discussion, oldest first.
@Index('ix_work_comments_work_item_created_at_id', [
  'workItemId',
  'createdAt',
  'id',
])
export class WorkCommentEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  workItemId: string;

  /** Markdown; null once deleted. */
  @Column({ type: 'text', nullable: true })
  body: string | null;

  @Column({ type: 'jsonb' })
  author: ApiTypes.Actor;

  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  /** When the current text was written: `createdAt` until it's edited. */
  @Column({ type: 'timestamptz' })
  bodyWrittenAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  editedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  deletedBy: ApiTypes.Actor | null;
}
