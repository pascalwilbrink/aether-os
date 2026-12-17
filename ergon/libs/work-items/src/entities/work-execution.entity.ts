import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

export const WORK_EXECUTORS = ['agent', 'workflow'] as const;
export type WorkExecutor = (typeof WORK_EXECUTORS)[number];

/**
 * One attempt at a work item (ergon/CLAUDE.md, WorkExecution): a Hephaestus
 * task started for it (`agent`), or a Kairos workflow run (`workflow`), with
 * its state as its owner last announced it. The owner stays the source of
 * truth; this is a projection, kept from its events in their order
 * (`sourceVersion`).
 */
@Entity({ name: 'work_executions' })
@Check('ck_work_executions_executor', `executor IN ('agent', 'workflow')`)
@Check(
  'ck_work_executions_reference',
  `(executor = 'agent' AND task_id IS NOT NULL AND agent_id IS NOT NULL AND agent_version_id IS NOT NULL AND workflow_run_id IS NULL) OR (executor = 'workflow' AND workflow_run_id IS NOT NULL AND task_id IS NULL)`,
)
@Index('ux_work_executions_task_id', ['taskId'], { unique: true })
@Index('ux_work_executions_workflow_run_id', ['workflowRunId'], {
  unique: true,
})
// A work item's executions, newest first.
@Index('ix_work_executions_work_item_created_at_id', [
  'workItemId',
  'createdAt',
  'id',
])
export class WorkExecutionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  workItemId: string;

  @Column({ type: 'text' })
  executor: WorkExecutor;

  /** Hephaestus's task (`agent`). */
  @Column({ type: 'uuid', nullable: true })
  taskId: string | null;

  @Column({ type: 'uuid', nullable: true })
  agentId: string | null;

  @Column({ type: 'uuid', nullable: true })
  agentVersionId: string | null;

  /** Kairos's workflow run (`workflow`). */
  @Column({ type: 'uuid', nullable: true })
  workflowRunId: string | null;

  @Column({ type: 'uuid', nullable: true })
  workflowId: string | null;

  @Column({ type: 'uuid', nullable: true })
  workflowVersionId: string | null;

  /** The task's status in Hephaestus, or the workflow run's in Kairos. */
  @Column({ type: 'text' })
  status: string;

  @Column({ type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ type: 'uuid', nullable: true })
  primaryArtifactId: string | null;

  /** The task's or workflow run's version (its events' `aggregateVersion`) last applied. */
  @Column({ type: 'integer' })
  sourceVersion: number;

  /** Grows with every `work-execution.*` event. */
  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;
}
