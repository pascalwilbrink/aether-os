import { HttpException, Injectable, Logger } from '@nestjs/common';

import {
  DomainError,
  KriterionEvents,
  OnDomainEvent,
  Propagation,
  runAsPrincipal,
  Transactional,
  ValidationProblemException,
  type DomainEvent,
  type Principal,
  type SuiteCreateFromTasks,
} from '@kriterion/core';

import { SuiteVersionsService } from './suite-versions.service.js';
import { SuitesFromTasks } from './suites-from-tasks.js';
import { SuitesService } from './suites.service.js';

/** Why a command can't make a suite: answered, never retried. */
class Rejection extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The `suite.create-from-tasks` command (../docs/skill-evolution.md,
 * Signals): a platform service (Agora, for an opportunity's target suite)
 * asks for a new suite and its first version from finished tasks. Handled
 * like `POST …/suites` and `POST …/versions/from-tasks`, as the sending
 * service; the inbox drops a command delivered again (its `eventId`).
 * Answered with `suite.created-from-tasks`, or
 * `suite.create-from-tasks-rejected` for one that can never succeed (no
 * task could be a case, invalid fields, an organization Polis refuses).
 * Hephaestus or Polis not answering throws, so the message is retried.
 */
@Injectable()
export class SuiteCommands {
  private readonly logger = new Logger(SuiteCommands.name);

  constructor(
    private readonly suites: SuitesService,
    private readonly fromTasks: SuitesFromTasks,
    private readonly versions: SuiteVersionsService,
    private readonly events: KriterionEvents,
  ) {}

  @OnDomainEvent('commands.suite.create-from-tasks')
  async onCreateFromTasks(
    command: DomainEvent<SuiteCreateFromTasks>,
  ): Promise<void> {
    const { organizationId } = command;
    if (!organizationId) {
      this.logger.warn(
        `suite.create-from-tasks ${command.eventId} without an organization; dropped`,
      );
      return;
    }
    try {
      await this.create(command, organizationId);
    } catch (error) {
      const rejection = rejectionOf(error);
      if (!rejection) throw error;
      this.logger.warn(
        `suite.create-from-tasks ${command.eventId} rejected: ${rejection.code}`,
      );
      await this.events.emit({
        eventType: 'suite.create-from-tasks-rejected',
        aggregateId: command.eventId,
        aggregateVersion: 1,
        organizationId,
        payload: {
          idempotencyKey: command.eventId,
          code: rejection.code,
          message: rejection.message.slice(0, 2000),
        },
      });
    }
  }

  /** In a savepoint: a command rejected halfway leaves no empty suite behind. */
  @Transactional({ propagation: Propagation.NESTED })
  private async create(
    command: DomainEvent<SuiteCreateFromTasks>,
    organizationId: string,
  ): Promise<void> {
    if (command.actor?.sub_type !== 'service') {
      throw new Rejection(
        'FORBIDDEN',
        'Only platform services send suite.create-from-tasks commands.',
      );
    }
    const problems = problemsOf(command.payload);
    if (problems.length > 0) {
      throw new Rejection('VALIDATION_FAILED', problems.join('; '));
    }
    const { name, description, taskIds, exclude } = command.payload;
    const answer = (
      suiteId: string,
      version: { id: string; version: number },
      used: number,
    ) =>
      this.events.emit({
        eventType: 'suite.created-from-tasks',
        aggregateId: command.eventId,
        aggregateVersion: 1,
        organizationId,
        payload: {
          idempotencyKey: command.eventId,
          suiteId,
          suiteVersionId: version.id,
          version: version.version,
          used,
          skipped: taskIds.length - used,
        },
      });
    // A command delivered again: answer again, for a sender that missed it.
    const made = await this.suites.bySourceCommand(
      organizationId,
      command.eventId,
    );
    if (made) {
      const first = await this.versions.findByNumber(
        organizationId,
        made.id,
        1,
      );
      await answer(made.id, first, first.cases.length);
      return;
    }
    await runAsPrincipal(
      servicePrincipal(command.actor.sub, organizationId),
      async () => {
        const suite = await this.suites.create(
          organizationId,
          { name, description: description ?? '' },
          command.eventId,
        );
        const created = await this.fromTasks.create(organizationId, suite.id, {
          taskIds,
          exclude,
        });
        await answer(suite.id, created.version, created.used.length);
      },
    );
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The command's fields against its schema (../contracts/kriterion.asyncapi.yaml). */
export function problemsOf(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return ['(payload): required'];
  const value = payload as Record<string, unknown>;
  const problems: string[] = [];
  const allowed = new Set(['name', 'description', 'taskIds', 'exclude']);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) problems.push(`${key}: not allowed`);
  }
  if (
    typeof value.name !== 'string' ||
    value.name.length < 1 ||
    value.name.length > 200
  ) {
    problems.push('name: 1 to 200 characters');
  }
  if (
    value.description !== undefined &&
    (typeof value.description !== 'string' || value.description.length > 2000)
  ) {
    problems.push('description: at most 2000 characters');
  }
  const ids = (key: string, min: number) => {
    const list = value[key];
    if (list === undefined && min === 0) return;
    if (
      !Array.isArray(list) ||
      list.length < min ||
      list.length > 100 ||
      !list.every((id) => typeof id === 'string' && UUID.test(id)) ||
      new Set(list).size !== list.length
    ) {
      problems.push(`${key}: ${min} to 100 distinct task IDs`);
    }
  };
  ids('taskIds', 1);
  ids('exclude', 0);
  return problems;
}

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

/** A command that can never succeed; null to retry. */
function rejectionOf(error: unknown): Rejection | null {
  if (error instanceof Rejection) return error;
  if (error instanceof DomainError) {
    return new Rejection(error.code, error.message);
  }
  if (error instanceof ValidationProblemException) {
    return new Rejection(
      'VALIDATION_FAILED',
      error.errors.map((problem) => problem.detail).join('; '),
    );
  }
  // Polis's or Hephaestus's refusals that retrying won't change; 429 and
  // 5xx are retried.
  if (error instanceof HttpException) {
    const status = error.getStatus();
    if (status >= 400 && status < 500 && status !== 429) {
      return new Rejection(
        status === 403
          ? 'FORBIDDEN'
          : status === 404
            ? 'NOT_FOUND'
            : 'CONFLICT',
        error.message,
      );
    }
  }
  return null;
}
