import { Injectable } from '@nestjs/common';

import { ArtifactsService } from '@hephaestus/artifacts';
import { HephaestusEvents, Transactional } from '@hephaestus/core';
import {
  TaskFeedbackService,
  TasksService,
  type FinishedTaskFacts,
} from '@hephaestus/tasks';

import { ExecutionsService } from './executions.service.js';
import { TaskOutcomes } from './task-outcomes.js';

/** Tasks per transaction. */
const BATCH = 100;

/**
 * The outcomes' backfill (docs/outcomes.md): `task.outcome-announced` for
 * every finished task, oldest first, each its whole outcome as Hephaestus
 * knows it now, for Kriterion to count tasks that finished before it
 * followed Hephaestus's events. A batch per transaction; the tasks don't
 * change (the event is on the task's aggregate at its current version).
 */
@Injectable()
export class TaskOutcomeAnnouncer {
  constructor(
    private readonly tasks: TasksService,
    private readonly artifacts: ArtifactsService,
    private readonly executions: ExecutionsService,
    private readonly feedback: TaskFeedbackService,
    private readonly outcomes: TaskOutcomes,
    private readonly events: HephaestusEvents,
  ) {}

  /** How many finished tasks were announced. */
  async announce(organizationId?: string): Promise<number> {
    let announced = 0;
    let after: string | null = null;
    for (;;) {
      const batch = await this.announceBatch(after, organizationId);
      announced += batch.length;
      if (batch.length < BATCH) return announced;
      after = batch[batch.length - 1];
    }
  }

  @Transactional()
  private async announceBatch(
    after: string | null,
    organizationId: string | undefined,
  ): Promise<string[]> {
    const tasks = await this.tasks.finishedForOutcomes(
      after,
      BATCH,
      organizationId,
    );
    for (const task of tasks) await this.announceOne(task);
    return tasks.map((task) => task.taskId);
  }

  private async announceOne(task: FinishedTaskFacts): Promise<void> {
    const [artifacts, agentReviews, feedback, used] = await Promise.all([
      this.artifacts.outcomeFacts(task.taskId),
      this.executions.agentReviewTotals(task.taskId),
      this.feedback.counts(task.taskId),
      this.outcomes.used(task.organizationId, task.taskId, task),
    ]);
    await this.events.emit({
      eventType: 'task.outcome-announced',
      aggregateId: task.taskId,
      aggregateVersion: task.version,
      organizationId: task.organizationId,
      projectId: task.projectId,
      payload: {
        taskId: task.taskId,
        topLevelTaskId: task.topLevelTaskId,
        parentTaskId: task.parentTaskId,
        agentId: task.agentId,
        agentVersionId: task.agentVersionId,
        taskTemplateId: task.taskTemplateId,
        taskTemplateVersion: task.taskTemplateVersion,
        requestedBy: task.requestedBy,
        createdAt: task.createdAt.toISOString(),
        status: task.status,
        failureReason: task.failureReason,
        finishedAt: task.finishedAt.toISOString(),
        verification: artifacts.verification,
        agentReviews,
        decisions: artifacts.decisions,
        pullRequest: artifacts.pullRequest && {
          state: artifacts.pullRequest.state,
          changedAt: artifacts.pullRequest.changedAt.toISOString(),
        },
        feedback,
        executions: used.executions,
        pausedSeconds: task.pausedSeconds,
        reviewWaitSeconds: task.reviewWaitSeconds,
        skills: used.skills,
        knowledge: used.knowledge,
      },
    });
  }
}
