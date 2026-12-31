import { HttpException, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import {
  DomainError,
  ErgonEvents,
  OnDomainEvent,
  ProblemException,
  Propagation,
  runAsPrincipal,
  Transactional,
  ValidationProblemException,
  zWorkItemRequest,
  zWorkItemTransitionRequest,
  type ApiTypes,
  type DomainEvent,
  type ErgonCommandPayloads,
  type Principal,
} from '@ergon/core';

import { WorkAssignmentsService } from './work-assignments.service.js';
import { WorkItemsService } from './work-items.service.js';

type WorkItemCreate = ErgonCommandPayloads['work-item.create'];
type WorkItemTransition = ErgonCommandPayloads['work-item.transition'];
type WorkItemAssign = ErgonCommandPayloads['work-item.assign'];

/** The command's payload, its work item checked against the HTTP API's schema. */
const zWorkItemCreate = z.strictObject({
  automationId: z.uuid().nullish(),
  workItem: zWorkItemRequest.strict(),
});

/** The transition command's payload, its action one the HTTP API takes. */
const zWorkItemTransition = z.strictObject({
  automationId: z.uuid().nullish(),
  workItemId: z.uuid(),
  action: zWorkItemTransitionRequest.shape.action,
  reason: z.string().max(2000).nullish(),
});

/** The assign command's payload, its assignment one the HTTP API takes. */
const zWorkItemAssign = z.strictObject({
  automationId: z.uuid().nullish(),
  workItemId: z.uuid(),
  assignee: z.strictObject({
    kind: z.enum(['person', 'team', 'agent', 'council']),
    id: z.uuid(),
    versionId: z.uuid().nullish(),
  }),
  role: z.enum(['responsible', 'contributor', 'reviewer', 'observer']),
  reason: z.string().max(2000).nullish(),
});

/** Why a command can't be done: answered, never retried. */
class Rejection extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The `work-item.create` command (ergon/CLAUDE.md, Commands; docs/events.md,
 * Commands): how platform services such as Kairos create work through
 * RabbitMQ, so it survives Ergon being down. It goes through
 * `WorkItemsService.create`, like `POST …/work-items`, with the command's
 * `eventId` as the idempotency key, so it validates the same way and a
 * resent command makes no second work item. The answer is an event:
 * `work-item.created` (published again for a resent command, with the key),
 * or `work-item.create-rejected` for a command that can never succeed.
 * Failures that may pass (Polis unreachable, the database) throw, so
 * Krepis's consumer retries the message.
 */
@Injectable()
export class WorkItemCommands {
  private readonly logger = new Logger(WorkItemCommands.name);

  constructor(
    private readonly items: WorkItemsService,
    private readonly assignments: WorkAssignmentsService,
    private readonly events: ErgonEvents,
  ) {}

  @OnDomainEvent('commands.work-item.create')
  async onCreate(command: DomainEvent<WorkItemCreate>): Promise<void> {
    const organizationId = command.organizationId;
    if (!organizationId) {
      // No tenant to answer in: an event needs one (docs/events.md).
      this.logger.warn(
        `work-item.create ${command.eventId} without an organization; dropped`,
      );
      return;
    }
    const automationId =
      typeof command.payload?.automationId === 'string'
        ? command.payload.automationId
        : null;
    try {
      await this.create(organizationId, command);
    } catch (error) {
      const rejection = rejectionOf(error);
      if (!rejection) {
        throw error;
      }
      this.logger.warn(
        `work-item.create ${command.eventId} rejected: ${rejection.code}`,
      );
      await this.events.emit({
        eventType: 'work-item.create-rejected',
        aggregateId: command.eventId,
        aggregateVersion: 1,
        organizationId,
        projectId: command.projectId ?? null,
        payload: {
          idempotencyKey: command.eventId,
          automationId,
          code: rejection.code,
          message: rejection.message,
        },
      });
    }
  }

  /**
   * The `work-item.transition` command: the action applied as the sending
   * service (`WorkItemsService.transitionByCommand`), answered with
   * `work-item.transition-completed`, or `work-item.transition-rejected`
   * for one that can never succeed. Redelivery is the inbox's to
   * deduplicate; failures that may pass throw and are retried.
   */
  @OnDomainEvent('commands.work-item.transition')
  async onTransition(command: DomainEvent<WorkItemTransition>): Promise<void> {
    const organizationId = command.organizationId;
    if (!organizationId) {
      this.logger.warn(
        `work-item.transition ${command.eventId} without an organization; dropped`,
      );
      return;
    }
    const payload = command.payload as Partial<WorkItemTransition> | undefined;
    const automationId =
      typeof payload?.automationId === 'string' ? payload.automationId : null;
    const workItemId =
      typeof payload?.workItemId === 'string' &&
      z.uuid().safeParse(payload.workItemId).success
        ? payload.workItemId
        : null;
    try {
      const moved = await this.transition(organizationId, command);
      await this.events.emit({
        eventType: 'work-item.transition-completed',
        aggregateId: moved.workItemId,
        aggregateVersion: moved.version,
        organizationId,
        projectId: moved.projectId,
        payload: {
          idempotencyKey: command.eventId,
          automationId,
          workItemId: moved.workItemId,
          action: moved.action,
          from: moved.from,
          to: moved.to,
          changed: moved.changed,
        },
      });
    } catch (error) {
      const rejection = rejectionOf(error);
      if (!rejection) {
        throw error;
      }
      this.logger.warn(
        `work-item.transition ${command.eventId} rejected: ${rejection.code}`,
      );
      await this.events.emit({
        eventType: 'work-item.transition-rejected',
        aggregateId: command.eventId,
        aggregateVersion: 1,
        organizationId,
        projectId: command.projectId ?? null,
        payload: {
          idempotencyKey: command.eventId,
          automationId,
          workItemId,
          code: rejection.code,
          message: rejection.message,
        },
      });
    }
  }

  /**
   * The `work-item.assign` command: the assignment made as the sending
   * service (`WorkAssignmentsService.assignByCommand`), answered with
   * `work-item.assign-completed` (`changed` false when the assignee already
   * held the role), or `work-item.assign-rejected` for one that can never
   * succeed. Redelivery is the inbox's to deduplicate.
   */
  @OnDomainEvent('commands.work-item.assign')
  async onAssign(command: DomainEvent<WorkItemAssign>): Promise<void> {
    const organizationId = command.organizationId;
    if (!organizationId) {
      this.logger.warn(
        `work-item.assign ${command.eventId} without an organization; dropped`,
      );
      return;
    }
    const payload = command.payload as Partial<WorkItemAssign> | undefined;
    const automationId =
      typeof payload?.automationId === 'string' ? payload.automationId : null;
    const workItemId =
      typeof payload?.workItemId === 'string' &&
      z.uuid().safeParse(payload.workItemId).success
        ? payload.workItemId
        : null;
    try {
      const done = await this.assign(organizationId, command);
      const { assignment } = done;
      await this.events.emit({
        eventType: 'work-item.assign-completed',
        aggregateId: assignment.id,
        aggregateVersion: assignment.status === 'active' ? 1 : 2,
        organizationId,
        projectId: done.projectId,
        payload: {
          idempotencyKey: command.eventId,
          automationId,
          workItemId: assignment.workItemId,
          assignmentId: assignment.id,
          assignee: {
            kind: assignment.assigneeKind,
            id: assignment.assigneeId,
            versionId: assignment.assigneeVersionId ?? null,
          },
          role: assignment.role,
          changed: done.changed,
        },
      });
    } catch (error) {
      const rejection = rejectionOf(error);
      if (!rejection) {
        throw error;
      }
      this.logger.warn(
        `work-item.assign ${command.eventId} rejected: ${rejection.code}`,
      );
      await this.events.emit({
        eventType: 'work-item.assign-rejected',
        aggregateId: command.eventId,
        aggregateVersion: 1,
        organizationId,
        projectId: command.projectId ?? null,
        payload: {
          idempotencyKey: command.eventId,
          automationId,
          workItemId,
          code: rejection.code,
          message: rejection.message,
        },
      });
    }
  }

  /** Assigns as the sending service, in a savepoint (as `create`). */
  @Transactional({ propagation: Propagation.NESTED })
  private async assign(
    organizationId: string,
    command: DomainEvent<WorkItemAssign>,
  ) {
    const actor = senderOf(command, 'work-item.assign');
    const parsed = zWorkItemAssign.safeParse(command.payload);
    if (!parsed.success) {
      throw validationRejection(parsed.error);
    }
    const { workItemId, assignee, role, reason } = parsed.data;
    const done = await runAsPrincipal(
      servicePrincipal(actor.sub, organizationId),
      () =>
        this.assignments.assignByCommand(
          organizationId,
          workItemId,
          {
            assignee: {
              kind: assignee.kind,
              id: assignee.id,
              ...(assignee.versionId ? { versionId: assignee.versionId } : {}),
            },
            role,
            ...(reason ? { reason } : {}),
          },
          actor,
          command.eventId,
        ),
    );
    if (command.projectId && done.projectId !== command.projectId) {
      // A project's sender assigns only its project's work (rolled back here).
      throw new Rejection(
        'NOT_FOUND',
        `Work item ${workItemId} isn't in project ${command.projectId}.`,
      );
    }
    return done;
  }

  /** Applies the transition as the sending service, in a savepoint (as `create`). */
  @Transactional({ propagation: Propagation.NESTED })
  private async transition(
    organizationId: string,
    command: DomainEvent<WorkItemTransition>,
  ) {
    const actor = senderOf(command, 'work-item.transition');
    const parsed = zWorkItemTransition.safeParse(command.payload);
    if (!parsed.success) {
      throw validationRejection(parsed.error);
    }
    const { workItemId, action, reason } = parsed.data;
    const moved = await runAsPrincipal(
      servicePrincipal(actor.sub, organizationId),
      () =>
        this.items.transitionByCommand(
          organizationId,
          workItemId,
          action,
          reason ?? null,
          actor,
        ),
    );
    if (command.projectId && moved.projectId !== command.projectId) {
      // A project's sender moves only its project's work (rolled back here).
      throw new Rejection(
        'NOT_FOUND',
        `Work item ${workItemId} isn't in project ${command.projectId}.`,
      );
    }
    return { ...moved, workItemId, action };
  }

  /**
   * Creates the work item as the sending service, in a savepoint: a command
   * rejected halfway leaves nothing behind, while the rejection is recorded
   * in the inbox's transaction.
   */
  @Transactional({ propagation: Propagation.NESTED })
  private async create(
    organizationId: string,
    command: DomainEvent<WorkItemCreate>,
  ): Promise<void> {
    const actor = senderOf(command, 'work-item.create');
    const parsed = zWorkItemCreate.safeParse(command.payload);
    if (!parsed.success) {
      throw validationRejection(parsed.error);
    }
    const request = parsed.data.workItem;
    if (
      command.projectId &&
      request.projectId !== undefined &&
      request.projectId !== command.projectId
    ) {
      throw new Rejection(
        'VALIDATION_FAILED',
        "workItem.projectId: must be the envelope's projectId.",
      );
    }
    await runAsPrincipal(servicePrincipal(actor.sub, organizationId), () =>
      this.items.create(organizationId, request, {
        command: {
          sender: actor,
          key: command.eventId,
        },
      }),
    );
  }
}

/**
 * The command's sender as the actor of what it does. Only platform services
 * send commands (the broker is the trust boundary; this keeps a leaked user
 * event from becoming work).
 */
function senderOf(
  command: DomainEvent<unknown>,
  name: string,
): ApiTypes.Actor & { sub: string } {
  const { actor } = command;
  if (actor?.sub_type !== 'service') {
    throw new Rejection(
      'FORBIDDEN',
      `Only platform services send ${name} commands.`,
    );
  }
  return {
    sub: actor.sub,
    subType: 'service',
    agentId: null,
    agentVersionId: null,
    taskId: null,
  };
}

/** A payload that doesn't parse, as `VALIDATION_FAILED`. */
function validationRejection(error: z.ZodError): Rejection {
  return new Rejection(
    'VALIDATION_FAILED',
    error.issues
      .map(
        (issue) => `${issue.path.join('.') || '(payload)'}: ${issue.message}`,
      )
      .join('; '),
  );
}

/** The sending service as the principal of its command (its events' actor). */
function servicePrincipal(sub: string, organizationId: string): Principal {
  return {
    sub,
    subType: 'service',
    organizationId,
    organizationRoles: [],
    projectRoles: {},
    projectId: null,
    taskId: null,
    taskTreeId: null,
    agentId: null,
    agentVersionId: null,
    sessionId: null,
    actor: null,
    scopes: ['platform:read'],
  };
}

/** A command that can never succeed, with the code the HTTP API would give; null to retry. */
function rejectionOf(error: unknown): Rejection | null {
  if (error instanceof Rejection) {
    return error;
  }
  if (error instanceof ValidationProblemException) {
    return new Rejection(
      'VALIDATION_FAILED',
      error.errors
        .map((e) => `${e.pointer ?? e.parameter ?? ''} ${e.detail}`.trim())
        .join('; '),
    );
  }
  if (error instanceof DomainError || error instanceof ProblemException) {
    const status = error instanceof ProblemException ? error.status : 409;
    return status === 429 || status >= 500
      ? null
      : new Rejection(error.code, error.message);
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const code =
      status === 403
        ? 'FORBIDDEN'
        : status === 404
          ? 'NOT_FOUND'
          : status === 409
            ? 'CONFLICT'
            : status >= 400 && status < 500 && status !== 429
              ? 'VALIDATION_FAILED'
              : null;
    return code ? new Rejection(code, error.message) : null;
  }
  return null;
}
