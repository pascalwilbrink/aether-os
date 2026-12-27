import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A person's rating of a finished task's result (docs/outcomes.md,
 * Feedback): one per person per task, replaceable. The comment stays here;
 * events carry only the rating.
 */
@Entity({ name: 'task_feedback' })
@Check('ck_task_feedback_rating', `rating IN ('good', 'bad')`)
@Index('ix_task_feedback_task_id_created_at', ['taskId', 'createdAt'])
@Index('uq_task_feedback_task_id_given_by', ['taskId', 'givenBy'], {
  unique: true,
})
export class TaskFeedbackEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_task_feedback' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'uuid' })
  taskId: string;

  @Column({ type: 'text' })
  rating: 'good' | 'bad';

  @Column({ type: 'text', nullable: true })
  comment: string | null;

  /** The person's Pistis `sub`; null once their account was erased. */
  @Column({ type: 'text', nullable: true })
  givenBy: string | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  /** The aggregate version of its events. */
  @Column({ type: 'integer', default: 1 })
  version: number;
}
