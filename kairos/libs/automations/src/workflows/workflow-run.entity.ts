import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kairos/core';

import type { StepResult } from './definitions.js';

export type WorkflowRunStatus = ApiTypes.WorkflowRunStatus;
export type WorkflowRunFailure = Exclude<ApiTypes.WorkflowRunFailure, null>;

/** What a run Ergon's work started passes on to its tasks' `workContext`. */
export interface WorkflowRunWorkContext {
  workItemId: string;
  /** The agent the work was assigned to (a task step's agent by default). */
  agentId: string;
  departmentId: string | null;
  teamId: string | null;
}

/**
 * One time a workflow ran (docs/workflows.md, Running): the version it
 * pinned, what started it, what its tasks run as and with, the trigger's
 * fields, the latest result of each step, and the step it's at.
 */
@Entity({ name: 'workflow_runs' })
@Check(
  'ck_workflow_runs_status',
  `status IN ('running', 'succeeded', 'failed', 'cancelled')`,
)
// Keyset pagination: a workflow's runs, newest first.
@Index('ix_workflow_runs_workflow_id_created_at_id', [
  'workflowId',
  'createdAt',
  'id',
])
// Waits and approval timeouts that are due (WorkflowRunner).
@Index('ix_workflow_runs_wake_at', ['wakeAt'], {
  where: `status = 'running' AND wake_at IS NOT NULL`,
})
export class WorkflowRunEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'uuid' })
  workflowId: string;

  @Column({ type: 'uuid' })
  workflowVersionId: string;

  @Column({ type: 'integer' })
  workflowVersionNumber: number;

  /** The automation (and its run) that started it; null for a start by hand. */
  @Column({ type: 'uuid', nullable: true })
  automationId: string | null;

  @Column({ type: 'uuid', nullable: true })
  automationRunId: string | null;

  /** Who started it by hand (their `sub`); null when an automation did. */
  @Column({ type: 'text', nullable: true })
  startedBy: string | null;

  /** The Ergon work item it's for (an `ergon.work-assigned` automation started it). */
  @Column({ type: 'uuid', nullable: true })
  workItemId: string | null;

  /** The work's context its task steps carry (Hephaestus's `workContext`, less the agent). */
  @Column({ type: 'jsonb', nullable: true })
  workContext: WorkflowRunWorkContext | null;

  @Column({ type: 'text' })
  status: WorkflowRunStatus;

  /** The step running or waiting; null once the run ended. */
  @Column({ type: 'text', nullable: true })
  currentStep: string | null;

  @Column({ type: 'uuid', nullable: true })
  currentStepRunId: string | null;

  /** What its tasks run as: the automation's service account, or the one a start by hand gave. */
  @Column({ type: 'uuid' })
  serviceAccountId: string;

  /** The repository link the automation's event gave (or its trigger names). */
  @Column({ type: 'uuid', nullable: true })
  repositoryLinkId: string | null;

  /** Knowledge pinned on its tasks: the automation's `context`. */
  @Column({ type: 'jsonb' })
  context: { kind: 'knowledge'; itemId: string }[];

  /** The automation's `maxActiveTasks`, for its tasks' `concurrencyLimit`. */
  @Column({ type: 'integer', nullable: true })
  maxActiveTasks: number | null;

  /** The trigger's fields (`trigger.*`). */
  @Column({ type: 'jsonb' })
  fields: Record<string, string>;

  /** Whether the fields came from a GitHub issue (its title is untrusted). */
  @Column({ type: 'boolean' })
  fromIssue: boolean;

  /** Each step's latest result (`steps.<key>.*`). */
  @Column({ type: 'jsonb' })
  results: Record<string, StepResult>;

  /** How many steps it ran (at most MAX_STEP_RUNS). */
  @Column({ type: 'integer' })
  stepCount: number;

  /** When its wait ends or its approval times out (WorkflowRunner). */
  @Column({ type: 'timestamptz', nullable: true })
  wakeAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  failure: WorkflowRunFailure | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  /** Its revision (ETag). */
  @Column({ type: 'integer' })
  version: number;
}
