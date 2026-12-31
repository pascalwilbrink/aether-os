import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import {
  ErgonEvents,
  findPage,
  isUniqueViolation,
  mapPage,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@ergon/core';

import { AssigneeDirectory } from '@ergon/assignees';

import { isClosed } from './domain/index.js';
import { WorkAssignmentEntity, type WorkItemEntity } from './entities/index.js';
import { WorkAccess } from './work-access.service.js';
import { WorkActivityService } from './work-activity.service.js';
import {
  AlreadyAssignedError,
  WorkItemClosedError,
} from './work-item.errors.js';
import { WorkItemMapper } from './work-item.mapper.js';
import { WorkItemStore } from './work-item.store.js';

type Response = ApiTypes.WorkAssignmentResponse;
type Assignee = ReturnType<WorkItemMapper['assignee']>;

/**
 * Who is responsible for work and who takes part (ergon/CLAUDE.md,
 * WorkAssignment): at most one active `responsible` per work item, a new one
 * ending the old; history kept. Every change is recorded and announced
 * (`work-assignment.changed`), which is how an agent gets started: Kairos
 * reacts to it, Ergon never runs anything.
 */
@Injectable()
export class WorkAssignmentsService {
  constructor(
    @InjectRepository(WorkAssignmentEntity)
    private readonly assignments: Repository<WorkAssignmentEntity>,
    private readonly items: WorkItemStore,
    private readonly access: WorkAccess,
    private readonly activity: WorkActivityService,
    private readonly events: ErgonEvents,
    private readonly mapper: WorkItemMapper,
    private readonly directory: AssigneeDirectory,
  ) {}

  async list(
    organizationId: string,
    workItemId: string,
    query: PageRequest & { status?: ApiTypes.WorkAssignmentStatus },
  ): Promise<Page<Response>> {
    const item = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(item, 'read');
    const { status, ...page } = query;
    const entities = await findPage(
      this.assignments,
      {
        where: { organizationId, workItemId, ...(status ? { status } : {}) },
        sortBy: 'startedAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) =>
      this.mapper.toAssignmentResponse(entity),
    );
  }

  @Transactional()
  async create(
    organizationId: string,
    workItemId: string,
    request: ApiTypes.WorkAssignmentRequest,
  ): Promise<Response> {
    const item = await this.items.get(organizationId, workItemId, true);
    this.access.assertCanOnItem(item, 'write');
    await this.access.assertAcceptsWrites(item);
    if (isClosed(item.status)) {
      throw new WorkItemClosedError(item.id, item.status);
    }
    return this.mapper.toAssignmentResponse(
      await this.assign(item, request, this.access.actor()),
    );
  }

  /**
   * The `work-item.assign` command (`WorkItemCommands`): assigns as the
   * sending service, on a work item that accepts writes and isn't closed;
   * an assignee already holding the role keeps it (`changed` false).
   */
  async assignByCommand(
    organizationId: string,
    workItemId: string,
    request: ApiTypes.WorkAssignmentRequest,
    sender: ApiTypes.Actor,
    commandId: string,
  ): Promise<{
    projectId: string | null;
    assignment: WorkAssignmentEntity;
    changed: boolean;
  }> {
    const item = await this.items.get(organizationId, workItemId, true);
    await this.access.assertAcceptsWrites(item);
    if (isClosed(item.status)) {
      throw new WorkItemClosedError(item.id, item.status);
    }
    const held = await this.assignments.findOne({
      where: {
        workItemId: item.id,
        assigneeKind: request.assignee.kind,
        assigneeId: request.assignee.id,
        role: request.role,
        status: 'active',
      },
    });
    const assignment = await this.assign(
      item,
      request,
      sender,
      true,
      commandId,
    );
    return { projectId: item.projectId, assignment, changed: !held };
  }

  /**
   * Checks the assignee: a version only for an agent (`400`), and one the
   * organization has (`UNKNOWN_ASSIGNEE`, `…_ARCHIVED`).
   */
  async assertAssignable(
    organizationId: string,
    assignee: ApiTypes.Assignee,
    pointer = '/assignee',
  ): Promise<void> {
    if (assignee.versionId && assignee.kind !== 'agent') {
      throw new ValidationProblemException([
        {
          pointer: `${pointer}/versionId`,
          parameter: null,
          code: 'INVALID',
          detail: 'Only an agent assignment is pinned to a version.',
        },
      ]);
    }
    await this.directory.assertAssignable(
      organizationId,
      assignee.kind,
      assignee.id,
    );
  }

  /** Whether the caller is this person of the organization (a person's own takeover). */
  callerIsPerson(organizationId: string, personId: string): Promise<boolean> {
    const actor = this.access.actor();
    return actor.subType === 'user'
      ? this.directory.isPersonOf(organizationId, personId, actor.sub)
      : Promise.resolve(false);
  }

  /** Whether `sub`'s approval settles the work: it has no reviewers, or they're one. */
  async mayApprove(item: WorkItemEntity, sub: string): Promise<boolean> {
    const reviewers = await this.assignments.findBy({
      workItemId: item.id,
      role: 'reviewer',
      status: 'active',
    });
    for (const { assigneeKind, assigneeId } of reviewers) {
      if (
        assigneeKind === 'person' &&
        (await this.directory.isPersonOf(item.organizationId, assigneeId, sub))
      ) {
        return true;
      }
    }
    return reviewers.length === 0;
  }

  /** The active responsible assignee of a work item, if any. */
  async responsibleOf(workItemId: string): Promise<Assignee | null> {
    return (await this.responsibleFor([workItemId])).get(workItemId) ?? null;
  }

  /**
   * Assigns someone to a locked work item the caller may change (a
   * responsible one ends the current one). With `keepHeld`, an assignee
   * already holding the role keeps that assignment instead of
   * `ALREADY_ASSIGNED`. `commandId` names the command that asked for it,
   * in `work-assignment.changed`.
   */
  async assign(
    item: WorkItemEntity,
    request: ApiTypes.WorkAssignmentRequest,
    actor: ApiTypes.Actor,
    keepHeld = false,
    commandId: string | null = null,
  ): Promise<WorkAssignmentEntity> {
    await this.assertAssignable(item.organizationId, request.assignee);
    const now = new Date();
    const entity = this.mapper.toAssignmentEntity(item, request, actor, now);
    const held = await this.assignments.findOne({
      where: {
        workItemId: item.id,
        assigneeKind: entity.assigneeKind,
        assigneeId: entity.assigneeId,
        role: entity.role,
        status: 'active',
      },
    });
    if (held) {
      if (keepHeld) return held;
      throw new AlreadyAssignedError(entity.role);
    }
    if (entity.role === 'responsible') {
      const current = await this.assignments.findOne({
        where: { workItemId: item.id, role: 'responsible', status: 'active' },
      });
      if (current) {
        await this.finish(item, current, actor, 'Reassigned', now);
      }
    }
    try {
      await this.assignments.insert(entity);
    } catch (error) {
      throw isUniqueViolation(error)
        ? new AlreadyAssignedError(entity.role)
        : error;
    }
    await this.announce(item, entity, 'started', actor, now, commandId);
    return entity;
  }

  /** Ending an ended assignment returns it unchanged. */
  @Transactional()
  async end(
    organizationId: string,
    workItemId: string,
    assignmentId: string,
    reason: string | undefined,
  ): Promise<Response> {
    const item = await this.items.get(organizationId, workItemId, true);
    this.access.assertCanOnItem(item, 'write');
    const entity = await this.assignments.findOne({
      where: { id: assignmentId, workItemId: item.id, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entity) {
      throw new NotFoundException(`Assignment ${assignmentId} not found`);
    }
    if (entity.status === 'active') {
      await this.access.assertAcceptsWrites(item);
      await this.finish(item, entity, this.access.actor(), reason ?? null);
    }
    return this.mapper.toAssignmentResponse(entity);
  }

  /**
   * Ends every active assignment of a person Polis deleted, a team it
   * archived, or an agent or council Agora archived, as Ergon's own work
   * (no actor).
   */
  async endAllFor(
    organizationId: string,
    kind: ApiTypes.AssigneeKind,
    assigneeId: string,
    reason: string,
  ): Promise<void> {
    const active = await this.assignments.find({
      where: {
        organizationId,
        assigneeKind: kind,
        assigneeId,
        status: 'active',
      },
      order: { workItemId: 'ASC', id: 'ASC' },
    });
    for (const { id, workItemId } of active) {
      const item = await this.items.get(organizationId, workItemId, true);
      const entity = await this.assignments.findOne({
        where: { id, status: 'active' },
        lock: { mode: 'pessimistic_write' },
      });
      if (entity) {
        await this.finish(item, entity, null, reason);
      }
    }
  }

  /** The active responsible assignee of each of these work items. */
  async responsibleFor(workItemIds: string[]): Promise<Map<string, Assignee>> {
    if (workItemIds.length === 0) {
      return new Map();
    }
    const entities = await this.assignments.find({
      where: {
        workItemId: In(workItemIds),
        role: 'responsible',
        status: 'active',
      },
    });
    return new Map(
      entities.map((entity) => [
        entity.workItemId,
        this.mapper.assignee(entity),
      ]),
    );
  }

  private async finish(
    item: WorkItemEntity,
    entity: WorkAssignmentEntity,
    actor: ApiTypes.Actor | null,
    reason: string | null,
    now = new Date(),
  ): Promise<void> {
    entity.status = 'ended';
    entity.endedAt = now;
    entity.endedBy = actor;
    entity.endReason = reason;
    entity.version = 2;
    await this.assignments.save(entity);
    await this.announce(item, entity, 'ended', actor, now);
  }

  private async announce(
    item: WorkItemEntity,
    entity: WorkAssignmentEntity,
    change: 'started' | 'ended',
    actor: ApiTypes.Actor | null,
    now: Date,
    commandId: string | null = null,
  ): Promise<void> {
    const assignee = this.mapper.assignee(entity);
    const reason = change === 'started' ? entity.reason : entity.endReason;
    await this.activity.record(
      item,
      change === 'started' ? 'assignment_started' : 'assignment_ended',
      actor,
      { assignmentId: entity.id, assignee, role: entity.role, reason },
      now,
    );
    await this.events.emit({
      eventType: 'work-assignment.changed',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: item.organizationId,
      projectId: item.projectId,
      payload: {
        change,
        assignmentId: entity.id,
        workItemId: item.id,
        workItemTitle: item.title,
        assignee,
        role: entity.role,
        reason,
        ...(commandId ? { commandId } : {}),
      },
    });
  }
}
