import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@ergon/core';

/**
 * A work template (ergon/CLAUDE.md, WorkTemplate): a reusable definition of
 * a kind of work (the work item's fields and brief, its parts, who is
 * responsible by default), a project's or the organization's.
 */
@Entity({ name: 'work_templates' })
@Check('ck_work_templates_status', `status IN ('active', 'archived')`)
// A name once per project (or among the organization's), and lists by name.
@Index('ux_work_templates_scope_name', ['organizationId', 'scopeId', 'name'], {
  unique: true,
})
export class WorkTemplateEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** Null for the organization's, usable in any project and outside them. */
  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  /** Its project, or its organization when it has none. */
  @Column({ type: 'uuid' })
  scopeId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'jsonb' })
  content: ApiTypes.WorkTemplateContent;

  @Column({ type: 'text' })
  status: ApiTypes.WorkTemplateStatus;

  @Column({ type: 'jsonb' })
  createdBy: ApiTypes.Actor;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  /** Grows with every change; work made from it records it. */
  @Column({ type: 'integer' })
  version: number;
}
