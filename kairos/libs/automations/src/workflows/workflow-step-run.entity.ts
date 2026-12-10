import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kairos/core';

import type { StepResult, StepType } from './definitions.js';

export type StepRunStatus = ApiTypes.WorkflowStepRunStatus;

/**
 * One time a step of a run ran. A task step's ID is its `task.create`
 * command's idempotency key; an approval's is what people decide on.
 */
@Entity({ name: 'workflow_step_runs' })
@Check(
  'ck_workflow_step_runs_status',
  `status IN ('running', 'waiting', 'completed', 'cancelled')`,
)
@Index('uq_workflow_step_runs_run_id_sequence', ['runId', 'sequence'], {
  unique: true,
})
// The step that started a task (Hephaestus's outcomes).
@Index('ix_workflow_step_runs_task_id', ['taskId'], {
  where: 'task_id IS NOT NULL',
})
export class WorkflowStepRunEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  runId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** Its place in the run: 1, 2, … */
  @Column({ type: 'integer' })
  sequence: number;

  @Column({ type: 'text' })
  key: string;

  @Column({ type: 'text' })
  type: StepType;

  @Column({ type: 'text' })
  status: StepRunStatus;

  @Column({ type: 'uuid', nullable: true })
  taskId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  result: StepResult | null;

  @Column({ type: 'timestamptz', nullable: true })
  wakeAt: Date | null;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;
}
