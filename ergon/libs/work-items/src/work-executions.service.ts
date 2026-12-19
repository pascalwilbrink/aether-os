import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, type Repository } from 'typeorm';

import {
  ErgonEvents,
  findPage,
  mapPage,
  OnDomainEvent,
  Transactional,
  type ApiTypes,
  type DomainEvent,
  type HephaestusEvents,
  type KairosEvents,
  type Page,
  type PageRequest,
} from '@ergon/core';

import { WorkExecutionEntity, type WorkItemEntity } from './entities/index.js';
import { WorkAccess } from './work-access.service.js';
import { WorkActivityService } from './work-activity.service.js';
import { WorkItemMapper } from './work-item.mapper.js';
import { WorkItemStore } from './work-item.store.js';
import { WorkItemsService } from './work-items.service.js';

const FINISHED = ['succeeded', 'failed', 'cancelled'] as const;
type Finished = (typeof FINISHED)[number];

/** A task whose result waits for its review, or was approved and is being delivered. */
const REVIEWED: readonly string[] = ['awaiting_review', 'delivering'];

/**
 * The attempts at work (ergon/CLAUDE.md, WorkExecution): Hephaestus's tasks
 * whose `workContext` names a work item, and Kairos's workflow runs started
 * for one, followed from their owners' events (`hephaestus.events`,
 * `kairos.events`) in their order. The owners stay the source of truth;
 * Ergon never drives a task or a run. When either starts, its work item
 * moves to `in_progress` (from `backlog` or `todo`). It follows a task's
 * review: to `in_review` while its result waits for one, back to
 * `in_progress` when it's sent back (or the task fails or is cancelled
 * there). When a task succeeds it goes to `in_review`, for a person to
 * decide, and on to `done` when one approved the task's result already
 * (`finishReviewed`). A workflow run's end changes only the record (its task
 * steps are tasks of their own, which move the work as any task does).
 * Those moves are Ergon's own (no actor), but for that approval, which is
 * the person's who gave it.
 */
@Injectable()
export class WorkExecutionsService {
  private readonly logger = new Logger(WorkExecutionsService.name);

  constructor(
    @InjectRepository(WorkExecutionEntity)
    private readonly executions: Repository<WorkExecutionEntity>,
    private readonly items: WorkItemStore,
    private readonly workItems: WorkItemsService,
    private readonly access: WorkAccess,
    private readonly activity: WorkActivityService,
    private readonly events: ErgonEvents,
    private readonly mapper: WorkItemMapper,
  ) {}

  /** Newest first; the work item's read permission. */
  async list(
    organizationId: string,
    workItemId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.WorkExecutionResponse>> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'read');
    const entities = await findPage(
      this.executions,
      {
        where: { organizationId, workItemId },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) =>
      this.mapper.toExecutionResponse(entity),
    );
  }

  /** A task for a work item of the organization: its execution starts. */
  @OnDomainEvent('hephaestus.task.created')
  @Transactional()
  async onTaskCreated(
    event: DomainEvent<HephaestusEvents.TaskCreated>,
  ): Promise<void> {
    const work = event.payload.workContext;
    if (!work || work.organizationId !== event.organizationId) return;
    const item = await this.findItem(work.organizationId, work.workItemId, {
      what: `Task ${event.payload.taskId}`,
    });
    if (!item) return;
    const entity = this.mapper.toExecutionEntity(
      item,
      {
        executor: 'agent',
        taskId: event.payload.taskId,
        agentId: work.agentId,
        agentVersionId: event.payload.agentVersionId,
        status: event.payload.status,
        sourceVersion: event.aggregateVersion,
      },
      new Date(),
    );
    await this.start(
      item,
      entity,
      `Its agent started on it (task ${event.payload.taskId})`,
    );
  }

  /** A workflow run Ergon's work started: its execution starts. */
  @OnDomainEvent('kairos.workflow-run.started')
  @Transactional()
  async onWorkflowRunStarted(
    event: DomainEvent<KairosEvents.WorkflowRunStarted>,
  ): Promise<void> {
    const workItemId = event.payload.workItemId;
    if (!workItemId || !event.organizationId) return;
    const item = await this.findItem(event.organizationId, workItemId, {
      what: `Workflow run ${event.payload.runId}`,
    });
    if (!item) return;
    const entity = this.mapper.toExecutionEntity(
      item,
      {
        executor: 'workflow',
        workflowRunId: event.payload.runId,
        workflowId: event.payload.workflowId,
        workflowVersionId: event.payload.workflowVersionId,
        status: 'running',
        sourceVersion: event.aggregateVersion,
      },
      new Date(),
    );
    await this.start(
      item,
      entity,
      `A workflow started on it (run ${event.payload.runId})`,
    );
  }

  /** How a workflow run ended; its work item keeps its status. */
  @OnDomainEvent('kairos.workflow-run.ended')
  @Transactional()
  async onWorkflowRunEnded(
    event: DomainEvent<KairosEvents.WorkflowRunEnded>,
  ): Promise<void> {
    if (!event.organizationId) return;
    const entity = await this.executions.findOne({
      where: {
        workflowRunId: event.payload.runId,
        organizationId: event.organizationId,
      },
      lock: { mode: 'pessimistic_write' },
    });
    await this.finish(entity, event.aggregateVersion, event.payload.status, {
      failureReason: event.payload.failureCode,
    });
  }

  private async findItem(
    organizationId: string,
    workItemId: string,
    source: { what: string },
  ): Promise<WorkItemEntity | null> {
    try {
      return await this.items.get(organizationId, workItemId);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      this.logger.warn(
        `${source.what} names work item ${workItemId}, which Ergon doesn't have`,
      );
      return null;
    }
  }

  /** Records a new execution once, and moves its work to `in_progress`. */
  private async start(
    item: WorkItemEntity,
    entity: WorkExecutionEntity,
    reason: string,
  ): Promise<void> {
    const now = entity.createdAt;
    const inserted: unknown[] = (
      await this.executions
        .createQueryBuilder()
        .insert()
        .values(entity)
        .orIgnore()
        .returning('id')
        .execute()
    ).raw;
    if (inserted.length === 0) return;
    await this.activity.record(
      item,
      'execution_started',
      null,
      this.activityDetails(entity),
      now,
    );
    await this.events.emit({
      eventType: 'work-execution.started',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: item.organizationId,
      projectId: item.projectId,
      payload: this.mapper.toExecutionPayload(entity),
    });
    await this.workItems.advance(
      item.organizationId,
      item.id,
      ['plan', 'start'],
      reason,
    );
  }

  /** What the activity says about an execution. */
  private activityDetails(
    entity: WorkExecutionEntity,
  ): Record<string, string | null> {
    return entity.executor === 'agent'
      ? {
          executionId: entity.id,
          executor: entity.executor,
          taskId: entity.taskId,
          agentId: entity.agentId,
        }
      : {
          executionId: entity.id,
          executor: entity.executor,
          workflowRunId: entity.workflowRunId,
          workflowId: entity.workflowId,
        };
  }

  /** The task's status, newer than what the execution has; a retry reopens it. */
  @OnDomainEvent('hephaestus.task.status-changed')
  @Transactional()
  async onTaskStatusChanged(
    event: DomainEvent<HephaestusEvents.TaskStatusChanged>,
  ): Promise<void> {
    const entity = await this.lockFor(event);
    if (!entity || event.aggregateVersion <= entity.sourceVersion) return;
    entity.status = event.payload.to;
    entity.sourceVersion = event.aggregateVersion;
    if (!(FINISHED as readonly string[]).includes(event.payload.to)) {
      // Retried: running again.
      entity.finishedAt = null;
      entity.failureReason = null;
      entity.primaryArtifactId = null;
    }
    entity.updatedAt = new Date();
    await this.executions.save(entity);
    await this.followReview(entity, event.payload);
  }

  /** The work goes to review with its task's result, and back with it. */
  private async followReview(
    entity: WorkExecutionEntity,
    { from, to, reason }: HephaestusEvents.TaskStatusChanged,
  ): Promise<void> {
    if (to === 'awaiting_review') {
      await this.workItems.advance(
        entity.organizationId,
        entity.workItemId,
        ['submit'],
        `Its agent's result waits for review (task ${entity.taskId})`,
      );
    } else if (
      REVIEWED.includes(from) &&
      !REVIEWED.includes(to) &&
      to !== 'succeeded'
    ) {
      await this.workItems.advance(
        entity.organizationId,
        entity.workItemId,
        ['request_changes'],
        reason === 'changes-requested'
          ? `Changes were requested on its agent's result (task ${entity.taskId})`
          : `Its agent's task is ${to.replaceAll('_', ' ')} (task ${entity.taskId})`,
      );
    }
  }

  @OnDomainEvent('hephaestus.task.succeeded')
  @Transactional()
  async onTaskSucceeded(
    event: DomainEvent<HephaestusEvents.TaskSucceeded>,
  ): Promise<void> {
    await this.finish(
      await this.lockFor(event),
      event.aggregateVersion,
      'succeeded',
      {
        primaryArtifactId: event.payload.primaryArtifactId,
      },
      event.payload.approvedBy ?? null,
    );
  }

  @OnDomainEvent('hephaestus.task.failed')
  @Transactional()
  async onTaskFailed(
    event: DomainEvent<HephaestusEvents.TaskFailed>,
  ): Promise<void> {
    await this.finish(
      await this.lockFor(event),
      event.aggregateVersion,
      'failed',
      {
        failureReason: event.payload.failureReason,
      },
    );
  }

  @OnDomainEvent('hephaestus.task.cancelled')
  @Transactional()
  async onTaskCancelled(
    event: DomainEvent<HephaestusEvents.TaskCancelled>,
  ): Promise<void> {
    await this.finish(
      await this.lockFor(event),
      event.aggregateVersion,
      'cancelled',
      {},
    );
  }

  /**
   * Records how the task or workflow run ended, once per ending (a retried
   * task can end again), and for a task's success moves the work to
   * `in_review`, and to `done` when `approvedBy` approved the result and
   * nothing else is being done for it.
   */
  private async finish(
    entity: WorkExecutionEntity | null,
    sourceVersion: number,
    status: Finished,
    outcome: Partial<
      Pick<WorkExecutionEntity, 'failureReason' | 'primaryArtifactId'>
    >,
    approvedBy: string | null = null,
  ): Promise<void> {
    if (!entity || sourceVersion < entity.sourceVersion) return;
    if (entity.finishedAt && entity.status === status) return;
    const now = new Date();
    Object.assign(entity, {
      status,
      failureReason: outcome.failureReason ?? null,
      primaryArtifactId: outcome.primaryArtifactId ?? null,
      sourceVersion,
      version: entity.version + 1,
      updatedAt: now,
      finishedAt: now,
    });
    await this.executions.save(entity);
    const item = await this.items.get(entity.organizationId, entity.workItemId);
    await this.activity.record(
      item,
      'execution_finished',
      null,
      {
        ...this.activityDetails(entity),
        status,
        failureReason: entity.failureReason,
      },
      now,
    );
    await this.events.emit({
      eventType: 'work-execution.completed',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: item.organizationId,
      projectId: item.projectId,
      payload: this.mapper.toExecutionPayload(entity),
    });
    if (status === 'succeeded' && entity.executor === 'agent') {
      await this.workItems.advance(
        item.organizationId,
        item.id,
        ['submit'],
        `Its agent's task succeeded (task ${entity.taskId}); a person decides whether it's done`,
      );
      const others = await this.executions.existsBy({
        workItemId: item.id,
        id: Not(entity.id),
        finishedAt: IsNull(),
      });
      if (approvedBy && !others) {
        await this.workItems.finishReviewed(
          item.organizationId,
          item.id,
          approvedBy,
          `Its agent's result was approved (task ${entity.taskId})`,
        );
      }
    }
  }

  /** The work item a task of the organization is done for; null for other tasks. */
  async workItemOfTask(
    organizationId: string,
    taskId: string,
  ): Promise<WorkItemEntity | null> {
    const execution = await this.executions.findOne({
      where: { organizationId, taskId },
    });
    return execution
      ? this.items.get(organizationId, execution.workItemId)
      : null;
  }

  /** The execution of the event's task, locked; null for other tasks. */
  private lockFor(
    event: DomainEvent<{ taskId: string }>,
  ): Promise<WorkExecutionEntity | null> {
    if (!event.organizationId) return Promise.resolve(null);
    return this.executions.findOne({
      where: {
        taskId: event.payload.taskId,
        organizationId: event.organizationId,
      },
      lock: { mode: 'pessimistic_write' },
    });
  }
}
