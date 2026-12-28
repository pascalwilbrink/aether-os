import { HttpException, Injectable, Logger } from '@nestjs/common';

import {
  DomainError,
  KriterionEvents,
  OnDomainEvent,
  Propagation,
  runAsPrincipal,
  Transactional,
  ValidationProblemException,
  zEvaluationComparisonRequest,
  type DomainEvent,
  type EvaluationComparisonCreate,
  type Principal,
} from '@kriterion/core';

import { EvaluationComparisonsService } from './evaluation-comparisons.service.js';

type ComparisonCreate = EvaluationComparisonCreate;

/** Why a command can't become a comparison: answered, never retried. */
class Rejection extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The `evaluation-comparison.create` command (../docs/skill-evolution.md,
 * Kriterion): how platform services (Agora, for skill candidates) start a
 * comparison, through RabbitMQ. It goes through the same service as `POST
 * …/evaluation-comparisons`, as the sending service, with the command's
 * `eventId` as the idempotency key. The answer is an event:
 * `evaluation-comparison.started` (published again for a command sent
 * again), or `evaluation-comparison.create-rejected` for one that can never
 * succeed. Failures that may pass (Polis unreachable, the database) throw,
 * so Krepis's consumer retries the message.
 */
@Injectable()
export class ComparisonCommands {
  private readonly logger = new Logger(ComparisonCommands.name);

  constructor(
    private readonly comparisons: EvaluationComparisonsService,
    private readonly events: KriterionEvents,
  ) {}

  @OnDomainEvent('commands.evaluation-comparison.create')
  async onCreate(command: DomainEvent<ComparisonCreate>): Promise<void> {
    const { organizationId, projectId } = command;
    if (!organizationId) {
      this.logger.warn(
        `evaluation-comparison.create ${command.eventId} without an organization; dropped`,
      );
      return;
    }
    try {
      await this.create(command);
    } catch (error) {
      const rejection = rejectionOf(error);
      if (!rejection) throw error;
      this.logger.warn(
        `evaluation-comparison.create ${command.eventId} rejected: ${rejection.code}`,
      );
      const payload = (command.payload ?? {}) as Partial<ComparisonCreate>;
      await this.events.emit({
        eventType: 'evaluation-comparison.create-rejected',
        aggregateId: command.eventId,
        aggregateVersion: 1,
        organizationId,
        projectId: projectId ?? undefined,
        payload: {
          idempotencyKey: command.eventId,
          suiteId: String(payload.suiteId ?? ''),
          agentId: String(payload.agentId ?? ''),
          candidateAgentVersionId: String(
            payload.candidateAgentVersionId ?? '',
          ),
          code: rejection.code,
          message: rejection.message,
        },
      });
    }
  }

  /** In a savepoint: a command rejected halfway leaves nothing behind. */
  @Transactional({ propagation: Propagation.NESTED })
  private async create(command: DomainEvent<ComparisonCreate>): Promise<void> {
    const { organizationId, projectId, actor } = command;
    if (!organizationId || !projectId) {
      throw new Rejection(
        'VALIDATION_FAILED',
        'An evaluation-comparison.create command needs a projectId.',
      );
    }
    // Only platform services send commands (the broker is the trust
    // boundary; this keeps a leaked user event from starting evaluations).
    if (actor?.sub_type !== 'service') {
      throw new Rejection(
        'FORBIDDEN',
        'Only platform services send evaluation-comparison.create commands.',
      );
    }
    const parsed = zEvaluationComparisonRequest
      .strict()
      .safeParse(command.payload);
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
    await runAsPrincipal(
      servicePrincipal(actor.sub, organizationId),
      async () => {
        const { created } = await this.comparisons.start(
          organizationId,
          projectId,
          parsed.data,
          command.eventId,
        );
        // A command sent again: answer again, for a sender that missed it.
        if (!created) {
          await this.comparisons.announceStarted(
            organizationId,
            command.eventId,
          );
        }
      },
    );
  }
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

/** A command that can never succeed, with the code the HTTP API would give; null to retry. */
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
