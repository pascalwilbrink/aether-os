import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@agora/core';

/**
 * A curator's extraction (../../../../docs/skill-evolution.md, The
 * extraction task): finished tasks handed to the organization's curator,
 * whose Hephaestus task proposes a candidate (or its next revision).
 */
@Entity({ name: 'skill_extractions' })
@Check(
  'ck_skill_extractions_status',
  `status IN ('requested', 'running', 'succeeded', 'failed')`,
)
@Check(
  'ck_skill_extractions_reason',
  `reason IN ('person', 'revision', 'opportunity', 'struggling')`,
)
@Index('ix_skill_extractions_organization_id_created_at', [
  'organizationId',
  'createdAt',
])
@Index('ix_skill_extractions_task_id', ['taskId'])
@Index('ix_skill_extractions_target_suite_command_id', ['targetSuiteCommandId'])
export class SkillExtractionEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'PK_skill_extractions',
  })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  reason: ApiTypes.SkillExtractionReason;

  @Column({ type: 'text' })
  status: ApiTypes.SkillExtractionStatus;

  @Column({ type: 'uuid' })
  agentId: string;

  @Column({ type: 'uuid', nullable: true })
  skillId: string | null;

  /** The candidate it proposed, or (a revision) the one it revises. */
  @Column({ type: 'uuid', nullable: true })
  candidateId: string | null;

  @Column({ type: 'uuid' })
  evidenceProjectId: string;

  @Column({ type: 'jsonb' })
  evidenceTaskIds: string[];

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** The curator's task in Hephaestus, once it's created. */
  @Column({ type: 'uuid', nullable: true })
  taskId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  failure: { code: string; message: string } | null;

  @Column({ type: 'text' })
  requestedBy: string;

  /** An opportunity's `suite.create-from-tasks` command to Kriterion, if one was sent. */
  @Column({ type: 'uuid', nullable: true })
  targetSuiteCommandId: string | null;

  /** The suite Kriterion made from the opportunity's other tasks, once it answered. */
  @Column({ type: 'uuid', nullable: true })
  targetSuiteId: string | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;
}
