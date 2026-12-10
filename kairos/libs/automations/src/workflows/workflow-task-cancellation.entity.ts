import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A task's cancellation that arrived before Kairos knew the task
 * (Hephaestus's `task.cancelled` handled before its `task.created`): kept
 * until `task.created` names the step that asked for it, which then ends
 * cancelled. Every cancelled task Kairos doesn't know lands here, so
 * `WorkflowRunner` prunes them after a day.
 */
@Entity({ name: 'workflow_task_cancellations' })
@Index('ix_workflow_task_cancellations_created_at', ['createdAt'])
export class WorkflowTaskCancellationEntity {
  @PrimaryColumn({ type: 'uuid' })
  taskId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
