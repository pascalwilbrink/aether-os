import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@ergon/core';

/**
 * A work queue (ergon/CLAUDE.md, WorkQueue): a named view of a project's
 * work (or the organization's outside any project) that waits for someone,
 * defined by a filter over work items; nothing is copied.
 */
@Entity({ name: 'work_queues' })
// A name once per project (or the organization's work outside any), and the
// list by name.
@Index('ux_work_queues_scope_name', ['organizationId', 'scopeId', 'name'], {
  unique: true,
})
export class WorkQueueEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** Null for a queue of the organization's work outside any project. */
  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  /** Its project, or its organization when it has none: one filter for either. */
  @Column({ type: 'uuid' })
  scopeId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  description: string;

  /** Who looks after it (a person or a team); grants nothing. */
  @Column({ type: 'jsonb', nullable: true })
  owner: ApiTypes.WorkQueueAssignee | null;

  @Column({ type: 'jsonb' })
  filter: ApiTypes.WorkQueueFilter;

  @Column({ type: 'jsonb' })
  createdBy: ApiTypes.Actor;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  /** Grows with every change; `If-Match` and events' `aggregateVersion`. */
  @Column({ type: 'integer' })
  version: number;
}
