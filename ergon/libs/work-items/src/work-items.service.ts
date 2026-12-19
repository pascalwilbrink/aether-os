import { Injectable, PreconditionFailedException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';

import {
  ErgonEvents,
  ifMatches,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@ergon/core';

import {
  decideTransition,
  isClosed,
  TRANSITIONS,
  type TransitionDecision,
} from './domain/index.js';
import type { WorkItemEntity } from './entities/index.js';
import { WorkAccess } from './work-access.service.js';
import { WorkActivityService } from './work-activity.service.js';
import { WorkAssignmentsService } from './work-assignments.service.js';
import { WorkDependenciesService } from './work-dependencies.service.js';
import {
  ChildrenOpenError,
  InvalidTransitionError,
  ReviewRequiredError,
  WorkItemClosedError,
} from './work-item.errors.js';
import { CONTENT_FIELDS, WorkItemMapper } from './work-item.mapper.js';
import { WorkItemStore } from './work-item.store.js';

type Response = ApiTypes.WorkItemResponse;

/**
 * Work items (ergon/CLAUDE.md, WorkItem and Work lifecycle): created,
 * changed and moved through the fixed lifecycle by people and agents alike,
 * each change recorded in the activity and announced. Blocked and the
 * responsible assignee are derived for every response.
 */
@Injectable()
export class WorkItemsService {
  constructor(
    private readonly items: WorkItemStore,
    private readonly assignments: WorkAssignmentsService,
    private readonly dependencies: WorkDependenciesService,
    private readonly activity: WorkActivityService,
    private readonly events: ErgonEvents,
    private readonly access: WorkAccess,
    private readonly mapper: WorkItemMapper,
  ) {}

  async list(
    organizationId: string,
    query: PageRequest & {
      projectId?: string;
      status?: ApiTypes.WorkItemStatus;
      parentId?: string;
    },
  ): Promise<Page<Response>> {
    const { projectId, status, parentId, ...page } = query;
    this.access.assertCan(projectId ?? null, 'read');
    const entities = await this.items.page(
      {
        organizationId,
        scopeId: projectId ?? organizationId,
        status,
        parentId,
      },
      page,
    );
    return {
      items: await this.present(entities.items),
      nextCursor: entities.nextCursor,
    };
  }

  /** A queue's work items; the queue's service checked the caller may read its scope. */
  async listMatching(
    scope: { organizationId: string; projectId: string | null },
    filter: ApiTypes.WorkQueueFilter,
    page: PageRequest,
  ): Promise<Page<Response>> {
    const entities = await this.items.pageMatching(
      {
        organizationId: scope.organizationId,
        scopeId: scope.projectId ?? scope.organizationId,
      },
      filter,
      page,
    );
    return {
      items: await this.present(entities.items),
      nextCursor: entities.nextCursor,
    };
  }

  async get(organizationId: string, workItemId: string): Promise<Response> {
    const entity = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(entity, 'read');
    return this.presentOne(entity);
  }

  async listActivity(
    organizationId: string,
    workItemId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.WorkActivityResponse>> {
    const entity = await this.items.get(organizationId, workItemId);
    this.access.assertCanOnItem(entity, 'read');
    return this.activity.list(entity, page);
  }

  /**
   * `command` is a `work-item.create` command (WorkItemCommands): the
   * sending platform service is the actor, trusted with the organization's
   * work (the broker is the trust boundary), and the command's `eventId`
   * makes the work item once; a repeated one announces it again.
   * `template` is the work template it's made from (WorkTemplatesService).
   */
  @Transactional()
  async create(
    organizationId: string,
    request: ApiTypes.WorkItemRequest,
    options: {
      command?: { sender: ApiTypes.Actor; key: string };
      template?: { id: string; version: number };
    } = {},
  ): Promise<Response> {
    const { command, template } = options;
    if (command) {
      const made = await this.items.findByCreationKey(
        organizationId,
        command.key,
      );
      if (made) {
        await this.announceCreated(made);
        return this.presentOne(made);
      }
    }
    let projectId = request.projectId ?? null;
    const parentId = request.parentId ?? null;
    if (parentId) {
      const parent = await this.items.get(organizationId, parentId, true);
      if (!command) {
        this.access.assertCanOnItem(parent, 'read');
      }
      if (request.projectId === undefined) {
        projectId = parent.projectId;
      } else if (projectId !== parent.projectId) {
        throw new ValidationProblemException([
          {
            pointer: '/projectId',
            parameter: null,
            code: 'INVALID',
            detail: "A child is in its parent's project.",
          },
        ]);
      }
      if (isClosed(parent.status)) {
        throw new WorkItemClosedError(parent.id, parent.status);
      }
    }
    if (!command) {
      this.access.assertCan(projectId, 'write');
    }
    await this.access.assertAcceptsWrites({ organizationId, projectId });
    await this.access.assertOwners(organizationId, {
      departmentId: request.departmentId ?? null,
      teamId: request.teamId ?? null,
    });
    const actor = command?.sender ?? this.access.actor();
    const now = new Date();
    const entity = this.mapper.toEntity(
      { organizationId, projectId, parentId },
      request,
      {
        kind:
          request.source?.kind ??
          (command ? 'automation' : this.access.defaultSource()),
        reference: request.source?.reference ?? null,
      },
      actor,
      now,
      { creationKey: command?.key ?? null, template },
    );
    await this.items.insert(entity);
    await this.activity.record(
      entity,
      'created',
      actor,
      { status: entity.status },
      now,
    );
    await this.announceCreated(entity);
    return this.presentOne(entity);
  }

  /** `work-item.created`, with the command's key when a command made it. */
  private async announceCreated(entity: WorkItemEntity): Promise<void> {
    await this.events.emit({
      eventType: 'work-item.created',
      aggregateId: entity.id,
      // A repeated command's answer carries the work item as it is now.
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: {
        workItem: this.mapper.toSnapshot(entity),
        ...(entity.creationKey ? { idempotencyKey: entity.creationKey } : {}),
      },
    });
  }

  /** The full content; changes nothing (and announces nothing) when it's the same. */
  @Transactional()
  async update(
    organizationId: string,
    workItemId: string,
    request: ApiTypes.WorkItemUpdate,
    ifMatch: string | undefined,
  ): Promise<Response> {
    const entity = await this.lockForWrite(organizationId, workItemId, ifMatch);
    if (entity.status === 'cancelled') {
      throw new WorkItemClosedError(entity.id, entity.status);
    }
    const content = this.mapper.content(request);
    const changedFields = CONTENT_FIELDS.filter(
      (field) => !isDeepStrictEqual(entity[field], content[field]),
    );
    if (changedFields.length === 0) {
      return this.presentOne(entity);
    }
    // Only a new department or team is checked: one archived since can stay.
    await this.access.assertOwners(organizationId, {
      departmentId:
        content.departmentId !== entity.departmentId
          ? content.departmentId
          : null,
      teamId: content.teamId !== entity.teamId ? content.teamId : null,
    });
    Object.assign(entity, content);
    const actor = this.access.actor();
    const now = this.touch(entity);
    await this.items.save(entity);
    await this.activity.record(
      entity,
      'updated',
      actor,
      { fields: changedFields },
      now,
    );
    await this.events.emit({
      eventType: 'work-item.updated',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId,
      projectId: entity.projectId,
      payload: { workItem: this.mapper.toSnapshot(entity), changedFields },
    });
    return this.presentOne(entity);
  }

  @Transactional()
  async transition(
    organizationId: string,
    workItemId: string,
    request: ApiTypes.WorkItemTransitionRequest,
    ifMatch: string | undefined,
  ): Promise<Response> {
    const entity = await this.lockForWrite(organizationId, workItemId, ifMatch);
    let openChildren = false;
    if (request.action === 'complete' || request.action === 'approve') {
      openChildren = await this.items.hasOpenChildren(entity.id);
    }
    const to = refuseOrMove(
      entity,
      request.action,
      decideTransition(entity, request.action, () => openChildren),
    );
    await this.apply(
      entity,
      request.action,
      to,
      request.reason ?? null,
      this.access.actor(),
    );
    return this.presentOne(entity);
  }

  /**
   * A `work-item.transition` command (WorkItemCommands): the action as the
   * sending platform service, trusted with the organization's work (the
   * broker is the trust boundary), without `If-Match`. A work item already
   * where the action leads changes nothing (`changed` false), so a workflow
   * moving work Ergon has already moved (a task that started it) goes on.
   */
  @Transactional()
  async transitionByCommand(
    organizationId: string,
    workItemId: string,
    action: ApiTypes.WorkItemAction,
    reason: string | null,
    sender: ApiTypes.Actor,
  ): Promise<{
    projectId: string | null;
    version: number;
    from: ApiTypes.WorkItemStatus;
    to: ApiTypes.WorkItemStatus;
    changed: boolean;
  }> {
    const entity = await this.items.get(organizationId, workItemId, true);
    await this.access.assertAcceptsWrites(entity);
    const from = entity.status;
    const { projectId } = entity;
    if (Object.values(TRANSITIONS[action]).includes(from)) {
      return {
        projectId,
        version: entity.version,
        from,
        to: from,
        changed: false,
      };
    }
    const openChildren =
      action === 'complete' || action === 'approve'
        ? await this.items.hasOpenChildren(entity.id)
        : false;
    const to = refuseOrMove(
      entity,
      action,
      decideTransition(entity, action, () => openChildren),
    );
    await this.apply(entity, action, to, reason, sender);
    return { projectId, version: entity.version, from, to, changed: true };
  }

  /**
   * Ergon's own transitions (no actor, no caller to check): the actions in
   * turn, each only if the lifecycle allows it from where the work item is
   * then; any it doesn't are skipped, never an error. For the work's agent
   * starting and finishing (`WorkExecutionsService`).
   */
  async advance(
    organizationId: string,
    workItemId: string,
    actions: ApiTypes.WorkItemAction[],
    reason: string,
  ): Promise<void> {
    const entity = await this.items.get(organizationId, workItemId, true);
    for (const action of actions) {
      const decision = decideTransition(entity, action, () => false);
      if ('to' in decision) {
        await this.apply(entity, action, decision.to, reason, null);
      }
    }
  }

  /**
   * Finishes work in review whose result a person approved where it was made
   * (a task's review in Hephaestus), as that person (`sub`): it isn't asked
   * twice. It stays in review for someone else when the work has reviewers
   * and they aren't one, and while a child is open.
   */
  async finishReviewed(
    organizationId: string,
    workItemId: string,
    sub: string,
    reason: string,
  ): Promise<void> {
    const entity = await this.items.get(organizationId, workItemId, true);
    if (!(await this.assignments.mayApprove(entity, sub))) return;
    const openChildren = await this.items.hasOpenChildren(entity.id);
    const decision = decideTransition(entity, 'approve', () => openChildren);
    if ('to' in decision) {
      await this.apply(entity, 'approve', decision.to, reason, {
        sub,
        subType: 'user',
        agentId: null,
        agentVersionId: null,
        taskId: null,
      });
    }
  }

  /** Moves the work item, records it and announces it. */
  private async apply(
    entity: WorkItemEntity,
    action: ApiTypes.WorkItemAction,
    to: ApiTypes.WorkItemStatus,
    reason: string | null,
    actor: ApiTypes.Actor | null,
  ): Promise<void> {
    const from = entity.status;
    const now = this.touch(entity);
    entity.status = to;
    if (to === 'in_progress') {
      entity.startedAt ??= now;
    }
    entity.completedAt = to === 'done' ? now : null;
    await this.items.save(entity);
    await this.activity.record(
      entity,
      'status_changed',
      actor,
      { from, to, action, reason },
      now,
    );
    await this.events.emit({
      eventType: 'work-item.status-changed',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: {
        workItem: this.mapper.toSnapshot(entity),
        from,
        to,
        action,
        reason,
      },
    });
  }

  /**
   * Locks the work item for a change: `work:write`, a project and
   * organization that accept writes, and `If-Match` when given.
   */
  private async lockForWrite(
    organizationId: string,
    workItemId: string,
    ifMatch: string | undefined,
  ): Promise<WorkItemEntity> {
    const entity = await this.items.get(organizationId, workItemId, true);
    this.access.assertCanOnItem(entity, 'write');
    if (ifMatch !== undefined && !ifMatches(ifMatch, entity.version)) {
      throw new PreconditionFailedException(
        `Work item ${entity.id} is at version ${entity.version}`,
      );
    }
    await this.access.assertAcceptsWrites(entity);
    return entity;
  }

  private touch(entity: WorkItemEntity): Date {
    const now = new Date();
    entity.version += 1;
    entity.updatedAt = now;
    return now;
  }

  private async presentOne(entity: WorkItemEntity): Promise<Response> {
    const [response] = await this.present([entity]);
    return response;
  }

  /** Responses with the derived fields, looked up for all at once. */
  private async present(entities: WorkItemEntity[]): Promise<Response[]> {
    const ids = entities.map((entity) => entity.id);
    const [responsible, blocked] = await Promise.all([
      this.assignments.responsibleFor(ids),
      this.dependencies.blockedAmong(ids),
    ]);
    return entities.map((entity) =>
      this.mapper.toResponse(
        entity,
        responsible.get(entity.id) ?? null,
        blocked.has(entity.id),
      ),
    );
  }
}

/** Where a decided transition goes, or the error for its refusal. */
function refuseOrMove(
  entity: WorkItemEntity,
  action: ApiTypes.WorkItemAction,
  decision: TransitionDecision,
): ApiTypes.WorkItemStatus {
  if ('to' in decision) {
    return decision.to;
  }
  throw decision.refused === 'REVIEW_REQUIRED'
    ? new ReviewRequiredError(entity.id)
    : decision.refused === 'CHILDREN_OPEN'
      ? new ChildrenOpenError(entity.id)
      : new InvalidTransitionError(entity.status, action);
}
