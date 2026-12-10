import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kairos/core';

import type { StoredScheduleTrigger } from './schedules.js';

export type AutomationStatus = ApiTypes.AutomationStatus;

/** A GitHub issue trigger as stored: every optional field filled in. */
export type StoredIssueTrigger = Required<ApiTypes.GitHubIssueTrigger>;
/** A work assignment trigger as stored: every optional field filled in. */
export type StoredWorkTrigger = Required<ApiTypes.WorkAssignedTrigger>;
/** A task outcome trigger as stored: every optional field filled in. */
export type StoredTaskTrigger = Required<ApiTypes.TaskOutcomeTrigger>;
/** An event trigger as stored: every optional field filled in. */
export type StoredEventTrigger = Required<ApiTypes.EventTrigger>;
/** The trigger as stored (`AutomationMapper`). */
export type StoredTrigger =
  | StoredIssueTrigger
  | StoredWorkTrigger
  | StoredScheduleTrigger
  | StoredTaskTrigger
  | StoredEventTrigger;

/** The action as stored: every optional field filled in. */
export type StoredAction = ApiTypes.AutomationAction &
  Required<
    Pick<
      ApiTypes.AutomationAction,
      | 'serviceAccountId'
      | 'workInRepository'
      | 'reviewArtifactKinds'
      | 'concurrency'
      | 'maxActiveTasks'
    >
  >;

/**
 * An automation (docs/automations.md): a trigger bound to the task an agent
 * runs when it fires, in one project. The trigger and the task are JSON,
 * as the API describes them.
 */
@Entity({ name: 'automations' })
@Check('ck_automations_status', `status IN ('active', 'paused', 'archived')`)
// Keyset pagination: a project's automations, newest first.
@Index('ix_automations_project_id_created_at_id', [
  'projectId',
  'createdAt',
  'id',
])
// Matching an event: an organization's active automations.
@Index('ix_automations_organization_id_status', ['organizationId', 'status'])
// Due schedules (ScheduleRunner).
@Index('ix_automations_next_fire_at', ['nextFireAt'])
export class AutomationEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text' })
  status: AutomationStatus;

  @Column({ type: 'jsonb' })
  trigger: StoredTrigger;

  @Column({ type: 'jsonb' })
  action: StoredAction;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'integer' })
  version: number;

  /**
   * Whether `action.serviceAccountId` is the automation's own (made by
   * Kairos when it was created, disabled when it's archived), not one the
   * caller named.
   */
  @Column({ type: 'boolean', default: false })
  ownServiceAccount: boolean;

  /**
   * When an active schedule fires next (ScheduleRunner); null for other
   * triggers and for paused and archived automations. Not part of
   * `version`: Kairos moves it as the schedule fires.
   */
  @Column({ type: 'timestamptz', nullable: true })
  nextFireAt: Date | null;
}
