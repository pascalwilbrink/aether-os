import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@hephaestus/core';

export type RoutineRunStatus =
  'starting' | 'running' | 'reported' | 'cancelled' | 'failed';

/**
 * One start of a person's Claude Code routine for an execution
 * (../docs/routines.md): recorded before it's started, so a run is never
 * started twice; `round` counts the runs of one execution (failed checks and
 * findings start it again). The report arrives here, on whichever instance
 * receives it, and the execution reads it.
 */
@Entity({ name: 'routine_runs' })
@Check(
  'ck_routine_runs_status',
  `status IN ('starting', 'running', 'reported', 'cancelled', 'failed')`,
)
@Index('uq_routine_runs_execution_id_round', ['executionId', 'round'], {
  unique: true,
})
@Index('ix_routine_runs_routine_id_created_at', ['routineId', 'createdAt'])
export class RoutineRunEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  taskId: string;

  @Column({ type: 'uuid' })
  executionId: string;

  @Column({ type: 'integer' })
  round: number;

  @Column({ type: 'text' })
  routineId: string;

  @Column({ type: 'text' })
  status: RoutineRunStatus;

  /** The one-time report token's SHA-256 (hex); never the token. */
  @Column({ type: 'text' })
  reportTokenHash: string;

  @Column({ type: 'text', nullable: true })
  sessionId: string | null;

  @Column({ type: 'text', nullable: true })
  sessionUrl: string | null;

  /** The task branch's head when it started; null without a repository. */
  @Column({ type: 'text', nullable: true })
  baseSha: string | null;

  /** The files the run may download (its task's inputs), by Loculus ID. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  inputFileIds: string[];

  @Column({ type: 'jsonb', nullable: true })
  report: ApiTypes.RoutineReport | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;
}
