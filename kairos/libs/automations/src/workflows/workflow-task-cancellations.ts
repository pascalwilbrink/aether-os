import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, type Repository } from 'typeorm';

import { WorkflowTaskCancellationEntity } from './workflow-task-cancellation.entity.js';

/**
 * Cancellations that overtook their task's creation (docs/workflows.md,
 * Running): Hephaestus's `task.cancelled` for a task Kairos doesn't know
 * yet is held here, and `task.created` takes it back to end the step it
 * names. Cancelled tasks that aren't Kairos's land here too; they're
 * pruned after a day.
 */
@Injectable()
export class WorkflowTaskCancellations {
  constructor(
    @InjectRepository(WorkflowTaskCancellationEntity)
    private readonly cancellations: Repository<WorkflowTaskCancellationEntity>,
  ) {}

  /** Keeps a cancellation for later (idempotent). */
  async hold(organizationId: string, taskId: string): Promise<void> {
    await this.cancellations
      .createQueryBuilder()
      .insert()
      .values({ taskId, organizationId, createdAt: new Date() })
      .orIgnore()
      .execute();
  }

  /** Whether a cancellation was held for the task; it's gone afterwards. */
  async take(organizationId: string, taskId: string): Promise<boolean> {
    const result = await this.cancellations.delete({ taskId, organizationId });
    return (result.affected ?? 0) > 0;
  }

  /** Forgets cancellations held since before `before`; how many. */
  async prune(before: Date): Promise<number> {
    const result = await this.cancellations.delete({
      createdAt: LessThan(before),
    });
    return result.affected ?? 0;
  }
}
