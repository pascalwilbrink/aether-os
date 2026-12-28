import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  DomainError,
  findPage,
  HephaestusEvents,
  mapPage,
  OnDomainEvent,
  Transactional,
  type ApiTypes,
  type DomainEvent,
  type Page,
  type PistisEvents,
} from '@hephaestus/core';
import { OrganizationsService } from '@hephaestus/tenancy';

import { TasksService } from '../tasks.service.js';
import { isTerminal } from '../task-transitions.js';
import { TaskFeedbackEntity } from './task-feedback.entity.js';

/** A task is rated once it's finished. */
export class TaskNotFinishedError extends DomainError {
  constructor(taskId: string) {
    super(
      `Task ${taskId} hasn't finished; its result can be rated once it has.`,
      'TASK_NOT_FINISHED',
    );
  }
}

/** Who rates: a person, by their Pistis `sub`. */
export interface Rater {
  sub: string;
  subType: 'user' | 'service_account' | 'service';
}

/**
 * People's ratings of finished tasks' results (docs/outcomes.md, Feedback):
 * `good` or `bad` with an optional comment, one per person per task.
 * `task.feedback-recorded` and `task.feedback-withdrawn` go to Kriterion's
 * outcomes, without the comment.
 */
@Injectable()
export class TaskFeedbackService {
  constructor(
    @InjectRepository(TaskFeedbackEntity)
    private readonly feedback: Repository<TaskFeedbackEntity>,
    private readonly tasks: TasksService,
    private readonly organizations: OrganizationsService,
    private readonly events: HephaestusEvents,
  ) {}

  async list(
    organizationId: string,
    projectId: string,
    taskId: string,
    page: { limit: number; cursor?: string },
  ): Promise<Page<ApiTypes.TaskFeedback> & { good: number; bad: number }> {
    await this.tasks.findById(organizationId, projectId, taskId);
    const entities = await findPage(
      this.feedback,
      { where: { taskId }, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );
    return {
      ...mapPage(entities, toResponse),
      ...(await this.counts(taskId)),
    };
  }

  /** How many people rate a task good and bad now. */
  async counts(taskId: string): Promise<{ good: number; bad: number }> {
    const counts = await this.feedback
      .createQueryBuilder('feedback')
      .select('feedback.rating', 'rating')
      .addSelect('COUNT(*)::int', 'count')
      .where('feedback.task_id = :taskId', { taskId })
      .groupBy('feedback.rating')
      .getRawMany<{ rating: 'good' | 'bad'; count: number }>();
    const count = (rating: 'good' | 'bad') =>
      counts.find((row) => row.rating === rating)?.count ?? 0;
    return { good: count('good'), bad: count('bad') };
  }

  async mine(
    organizationId: string,
    projectId: string,
    taskId: string,
    rater: Rater,
  ): Promise<ApiTypes.TaskFeedback> {
    await this.tasks.findById(organizationId, projectId, taskId);
    const own = await this.feedback.findOneBy({
      taskId,
      givenBy: personOf(rater),
    });
    if (!own) {
      throw new NotFoundException(`No rating of task ${taskId} by you`);
    }
    return toResponse(own);
  }

  /** Rates the task, or changes the person's rating. */
  @Transactional()
  async rate(
    organizationId: string,
    projectId: string,
    taskId: string,
    rater: Rater,
    request: ApiTypes.TaskFeedbackRequest,
  ): Promise<ApiTypes.TaskFeedback> {
    const person = personOf(rater);
    await this.organizations.assertAcceptsWrites(organizationId);
    const task = await this.tasks.findById(organizationId, projectId, taskId);
    if (!isTerminal(task.status)) {
      throw new TaskNotFinishedError(taskId);
    }
    const now = new Date();
    const comment = request.comment?.trim() || null;
    const existing = await this.feedback.findOne({
      where: { taskId, givenBy: person },
      lock: { mode: 'pessimistic_write' },
    });
    const previousRating = existing?.rating ?? null;
    const entity =
      existing ??
      Object.assign(new TaskFeedbackEntity(), {
        id: uuidv7(),
        organizationId,
        projectId,
        taskId,
        givenBy: person,
        createdAt: now,
        version: 0,
      });
    if (existing && existing.rating === request.rating) {
      // The same rating: only the comment changes, which no event carries.
      existing.comment = comment;
      existing.updatedAt = now;
      return toResponse(await this.feedback.save(existing));
    }
    entity.rating = request.rating;
    entity.comment = comment;
    entity.updatedAt = now;
    entity.version += 1;
    await this.feedback.save(entity);
    await this.events.emit({
      eventType: 'task.feedback-recorded',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      projectId,
      payload: {
        feedbackId: entity.id,
        taskId,
        agentVersionId: task.agentVersionId,
        rating: entity.rating,
        previousRating,
      },
    });
    return toResponse(entity);
  }

  /** Withdraws the person's rating; nothing when there's none. */
  @Transactional()
  async withdraw(
    organizationId: string,
    projectId: string,
    taskId: string,
    rater: Rater,
  ): Promise<void> {
    const person = personOf(rater);
    const task = await this.tasks.findById(organizationId, projectId, taskId);
    const existing = await this.feedback.findOne({
      where: { taskId, givenBy: person },
      lock: { mode: 'pessimistic_write' },
    });
    if (!existing) {
      return;
    }
    await this.feedback.delete({ id: existing.id });
    await this.events.emit({
      eventType: 'task.feedback-withdrawn',
      aggregateId: existing.id,
      aggregateVersion: existing.version + 1,
      organizationId,
      projectId,
      payload: {
        feedbackId: existing.id,
        taskId,
        agentVersionId: task.agentVersionId,
        rating: existing.rating,
      },
    });
  }

  /** An erased person's ratings stay, without who gave them (docs/deletion.md). */
  @OnDomainEvent('pistis.user.deleted')
  @Transactional()
  async onUserDeleted(
    event: DomainEvent<PistisEvents.UserDeleted>,
  ): Promise<void> {
    await this.feedback.update(
      { givenBy: event.payload.userId },
      { givenBy: null },
    );
  }
}

/** Only people rate, in this first form (service accounts: an open question). */
function personOf(rater: Rater): string {
  if (rater.subType !== 'user') {
    throw new ForbiddenException('Only people rate tasks');
  }
  return rater.sub;
}

function toResponse(entity: TaskFeedbackEntity): ApiTypes.TaskFeedback {
  return {
    id: entity.id,
    taskId: entity.taskId,
    rating: entity.rating,
    comment: entity.comment,
    givenBy: entity.givenBy,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}
