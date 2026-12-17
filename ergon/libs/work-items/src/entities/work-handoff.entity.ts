import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@ergon/core';

/**
 * A request to move responsibility or bring someone in (ergon/CLAUDE.md,
 * WorkHandoff), and how it was decided. Accepting it assigns the one it's
 * addressed to; it never changes the work's status.
 */
@Entity({ name: 'work_handoffs' })
@Check(
  'ck_work_handoffs_kind',
  `kind IN ('review', 'delegation', 'assistance', 'takeover')`,
)
@Check(
  'ck_work_handoffs_status',
  `status IN ('requested', 'accepted', 'declined', 'cancelled')`,
)
@Check(
  'ck_work_handoffs_to_kind',
  `to_kind IN ('person', 'team', 'agent', 'council')`,
)
// One handoff waits at a time per work item.
@Index('ux_work_handoffs_requested', ['workItemId'], {
  unique: true,
  where: `status = 'requested'`,
})
// A work item's handoffs, newest first.
@Index('ix_work_handoffs_work_item_requested_at_id', [
  'workItemId',
  'requestedAt',
  'id',
])
export class WorkHandoffEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  workItemId: string;

  @Column({ type: 'text' })
  kind: ApiTypes.WorkHandoffKind;

  /** Who was responsible when it was asked. */
  @Column({ type: 'jsonb', nullable: true })
  from: ApiTypes.AssigneeRef | null;

  @Column({ type: 'text' })
  toKind: ApiTypes.AssigneeKind;

  @Column({ type: 'uuid' })
  toId: string;

  @Column({ type: 'uuid', nullable: true })
  toVersionId: string | null;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'text' })
  status: ApiTypes.WorkHandoffStatus;

  @Column({ type: 'jsonb' })
  requestedBy: ApiTypes.Actor;

  @Column({ type: 'timestamptz' })
  requestedAt: Date;

  @Column({ type: 'jsonb', nullable: true })
  resolvedBy: ApiTypes.Actor | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  /** The assignment accepting it made, or the one the addressee already held. */
  @Column({ type: 'uuid', nullable: true })
  assignmentId: string | null;

  /** 1 requested, 2 decided (its events' `aggregateVersion`). */
  @Column({ type: 'integer' })
  version: number;
}
