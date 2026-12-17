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
  type DomainEvent,
  type ErgonCommandPayloads,
  type Principal,
} from '@ergon/core';

import { WorkItemsService } from './work-items.service.js';

type WorkItemCreate = ErgonCommandPayloads['work-item.create'];

/** The command's payload, its work item checked against the HTTP API's schema. */
const zWorkItemCreate = z.strictObject({
  automationId: z.uuid().nullish(),
  workItem: zWorkItemRequest.strict(),
});

/** Why a command can't become a work item: answered, never retried. */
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
   * Creates the work item as the sending service, in a savepoint: a command
   * rejected halfway leaves nothing behind, while the rejection is recorded
   * in the inbox's transaction.
   */
  @Transactional({ propagation: Propagation.NESTED })
  private async create(
    organizationId: string,
    command: DomainEvent<WorkItemCreate>,
  ): Promise<void> {
    const { actor } = command;
    // Only platform services send commands (the broker is the trust
    // boundary; this keeps a leaked user event from becoming work).
    if (actor?.sub_type !== 'service') {
      throw new Rejection(
        'FORBIDDEN',
        'Only platform services send work-item.create commands.',
      );
    }
    const parsed = zWorkItemCreate.safeParse(command.payload);
    if (!parsed.success) {
      throw new Rejection(
        'VALIDATION_FAILED',
        parsed.error.issues
          .map(
            (issue) =>
              `${issue.path.join('.') || '(payload)'}: ${issue.message}`,
          )
          .join('; '),
      );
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
          sender: {
            sub: actor.sub,
            subType: 'service',
            agentId: null,
            agentVersionId: null,
            taskId: null,
          },
          key: command.eventId,
        },
      }),
    );
  }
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
