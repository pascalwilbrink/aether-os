import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  ErgonEvents,
  findPage,
  isUniqueViolation,
  mapPage,
  Transactional,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@ergon/core';

import { isClosed } from './domain/index.js';
import { WorkHandoffEntity, type WorkItemEntity } from './entities/index.js';
import { WorkAccess } from './work-access.service.js';
import { WorkActivityService } from './work-activity.service.js';
import { WorkAssignmentsService } from './work-assignments.service.js';
import { WorkHandoffMapper } from './work-handoff.mapper.js';
import {
  HandoffPendingError,
  HandoffResolvedError,
  WorkItemClosedError,
} from './work-item.errors.js';
import { WorkItemStore } from './work-item.store.js';

type Response = ApiTypes.WorkHandoffResponse;
type Decision = 'accept' | 'decline' | 'cancel';

/** The role accepting a handoff of each kind gives the one it's addressed to. */
const ROLE_OF: Record<ApiTypes.WorkHandoffKind, ApiTypes.WorkAssignmentRole> = {
  delegation: 'responsible',
  takeover: 'responsible',
  review: 'reviewer',
  assistance: 'contributor',
};

const STATUS_OF: Record<Decision, ApiTypes.WorkHandoffStatus> = {
  accept: 'accepted',
  decline: 'declined',
  cancel: 'cancelled',
};

/**
 * Handoffs (ergon/CLAUDE.md, WorkHandoff): someone asked to take over,
 * review or help with a work item, and how that was decided. Accepting one
 * assigns the one it's addressed to, through `WorkAssignmentsService`; a
 * handoff never moves the work's status. One waits at a time per work item.
 * Anyone who may change the work decides; a person taking over work
 * themselves is assigned at once.
 */
@Injectable()
export class WorkHandoffsService {
  constructor(
    @InjectRepository(WorkHandoffEntity)
    private readonly handoffs: Repository<WorkHandoffEntity>,
    private readonly items: WorkItemStore,
    private readonly access: WorkAccess,
    private readonly assignments: WorkAssignmentsService,
    private readonly activity: WorkActivityService,
    private readonly events: ErgonEvents,
    private readonly mapper: WorkHandoffMapper,
  ) {}

  /** Newest first; the work item's read permission. */
  async list(
    organizationId: string,
    workItemId: string,
    query: PageRequest & { status?: ApiTypes.WorkHandoffStatus },
  ): Promise<Page<Response>> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'read');
    const { status, ...page } = query;
    const entities = await findPage(
      this.handoffs,
      {
        where: { organizationId, workItemId, ...(status ? { status } : {}) },
        sortBy: 'requestedAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async get(
    organizationId: string,
    workItemId: string,
    handoffId: string,
  ): Promise<Response> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'read');
    return this.mapper.toResponse(await this.find(item, handoffId));
  }

  @Transactional()
  async request(
    organizationId: string,
    workItemId: string,
    request: ApiTypes.WorkHandoffRequest,
  ): Promise<Response> {
    const item = await this.items.get(organizationId, workItemId, true);
    this.access.assertCanOnItem(item, 'write');
    await this.access.assertAcceptsWrites(item);
    if (isClosed(item.status)) {
      throw new WorkItemClosedError(item.id, item.status);
    }
    await this.assignments.assertAssignable(organizationId, request.to, '/to');
    const pending = await this.handoffs.findOne({
      where: { workItemId: item.id, status: 'requested' },
    });
    if (pending) throw new HandoffPendingError(pending.id);

    const actor = this.access.actor();
    const now = new Date();
    const entity = this.mapper.toEntity(
      item,
      request,
      await this.assignments.responsibleOf(item.id),
      actor,
      now,
    );
    try {
      await this.handoffs.insert(entity);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const other = await this.handoffs.findOneOrFail({
        where: { workItemId: item.id, status: 'requested' },
      });
      throw new HandoffPendingError(other.id);
    }
    await this.announce(item, entity, actor, now);

    // A person taking over work themselves needs nobody's yes.
    if (
      request.kind === 'takeover' &&
      request.to.kind === 'person' &&
      (await this.assignments.callerIsPerson(organizationId, request.to.id))
    ) {
      await this.decide(item, entity, 'accept', undefined, actor);
    }
    return this.mapper.toResponse(entity);
  }

  @Transactional()
  async resolve(
    organizationId: string,
    workItemId: string,
    handoffId: string,
    decision: Decision,
    comment: string | undefined,
  ): Promise<Response> {
    const item = await this.items.get(organizationId, workItemId, true);
    this.access.assertCanOnItem(item, 'write');
    const entity = await this.find(item, handoffId, true);
    if (entity.status !== 'requested') {
      throw new HandoffResolvedError(entity.id, entity.status);
    }
    await this.access.assertAcceptsWrites(item);
    if (decision === 'accept' && isClosed(item.status)) {
      throw new WorkItemClosedError(item.id, item.status);
    }
    await this.decide(item, entity, decision, comment, this.access.actor());
    return this.mapper.toResponse(entity);
  }

  private async decide(
    item: WorkItemEntity,
    entity: WorkHandoffEntity,
    decision: Decision,
    comment: string | undefined,
    actor: ApiTypes.Actor,
  ): Promise<void> {
    if (decision === 'accept') {
      const assignment = await this.assignments.assign(
        item,
        {
          assignee: this.mapper.to(entity),
          role: ROLE_OF[entity.kind],
          reason: `Handoff (${entity.kind}): ${entity.reason}`,
        },
        actor,
        true,
      );
      entity.assignmentId = assignment.id;
    }
    const now = new Date();
    Object.assign(entity, {
      status: STATUS_OF[decision],
      resolvedBy: actor,
      resolvedAt: now,
      comment: comment ?? null,
      version: 2,
    });
    await this.handoffs.save(entity);
    await this.announce(item, entity, actor, now);
  }

  private async find(
    item: WorkItemEntity,
    handoffId: string,
    lock = false,
  ): Promise<WorkHandoffEntity> {
    const entity = await this.handoffs.findOne({
      where: {
        id: handoffId,
        workItemId: item.id,
        organizationId: item.organizationId,
      },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) throw new NotFoundException(`Handoff ${handoffId} not found`);
    return entity;
  }

  private async announce(
    item: WorkItemEntity,
    entity: WorkHandoffEntity,
    actor: ApiTypes.Actor,
    now: Date,
  ): Promise<void> {
    const requested = entity.version === 1;
    await this.activity.record(
      item,
      requested ? 'handoff_requested' : 'handoff_resolved',
      actor,
      {
        handoffId: entity.id,
        kind: entity.kind,
        to: this.mapper.to(entity),
        status: entity.status,
        reason: requested ? entity.reason : entity.comment,
      },
      now,
    );
    await this.events.emit({
      eventType: requested ? 'work-handoff.requested' : 'work-handoff.resolved',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: item.organizationId,
      projectId: item.projectId,
      payload: this.mapper.toPayload(item, entity),
    });
  }
}
