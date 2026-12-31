import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kairos/core';

import type { Condition, StepResult, StepType } from './definitions.js';

export type StepRunStatus = ApiTypes.WorkflowStepRunStatus;

/** The path a step runs on: the main path, or a parallel step's branch. */
export interface StepLane {
  parentStepRunId: string | null;
  branch: string | null;
}

export const MAIN_PATH: StepLane = { parentStepRunId: null, branch: null };

/** The path a step run is on. */
export function laneOf(step: {
  parentStepRunId: string | null;
  branch: string | null;
}): StepLane {
  return { parentStepRunId: step.parentStepRunId, branch: step.branch };
}

/** How one of a parallel step's branches went, and why it failed. */
export interface BranchState {
  key: string;
  status: 'running' | 'succeeded' | 'failed' | 'cancelled';
  failure?: Exclude<ApiTypes.WorkflowRunFailure, null> | null;
}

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
// Event steps waiting for their event (docs/workflows.md, Waiting for an event).
@Index('ix_workflow_step_runs_waiting_event', ['organizationId', 'event'], {
  where: `status = 'waiting' AND event IS NOT NULL`,
})
// Waits and approval and event timeouts that are due (WorkflowRunner).
@Index('ix_workflow_step_runs_wake_at', ['wakeAt'], {
  where: `status = 'waiting' AND wake_at IS NOT NULL`,
})
// A parallel step's branches' steps (cancelled once it's decided).
@Index('ix_workflow_step_runs_parent_step_run_id', ['parentStepRunId'], {
  where: 'parent_step_run_id IS NOT NULL',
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

  /** The parallel step's run whose branch it's in; null outside any branch. */
  @Column({ type: 'uuid', nullable: true })
  parentStepRunId: string | null;

  /** The branch it's in (the step it starts at); null outside any branch. */
  @Column({ type: 'text', nullable: true })
  branch: string | null;

  /** A parallel step's branches and how each went; null for other steps. */
  @Column({ type: 'jsonb', nullable: true })
  branches: BranchState[] | null;

  @Column({ type: 'uuid', nullable: true })
  taskId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  result: StepResult | null;

  @Column({ type: 'timestamptz', nullable: true })
  wakeAt: Date | null;

  /** An event step's event (the catalogue's name); null for other steps. */
  @Column({ type: 'text', nullable: true })
  event: string | null;

  /**
   * An event step's condition with the run's fields filled in when it
   * started; null takes the first such event.
   */
  @Column({ type: 'jsonb', nullable: true })
  eventCondition: Condition | null;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;
}
