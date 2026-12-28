import { Injectable, Logger } from '@nestjs/common';

import {
  DomainError,
  OnDomainEvent,
  runAsPrincipal,
  Transactional,
  type DomainEvent,
  type Principal,
  type HephaestusEvents,
} from '@agora/core';
import { SkillsService } from '@agora/skills';

import { CandidateReviews } from './candidate-reviews.js';
import type { SkillExtractionEntity } from './skill-extraction.entity.js';
import { SkillCandidatesService } from './skill-candidates.service.js';
import { SkillExtractionsService } from './skill-extractions.service.js';

/** What Agora takes from Hephaestus's `hephaestus.events`. */
export const HEPHAESTUS_SUBSCRIPTIONS = [
  'skill-candidate.submitted',
  'task.created',
  'task.create-rejected',
  'task.succeeded',
  'task.failed',
  'task.cancelled',
] as const;

/** A curator's task ended before its candidate's event was in: tried again. */
class CandidateNotSubmittedYetError extends Error {
  constructor(taskId: string) {
    super(`The candidate of curator task ${taskId} isn't in yet.`);
  }
}

/**
 * Follows the curators' tasks (../../../../docs/skill-evolution.md, The
 * extraction task) from Hephaestus's events: a submitted proposal becomes
 * a candidate, or the next revision of the one it names, as the task
 * (`source.kind: task`); the extraction runs once Hephaestus made its
 * task, succeeds once the task did with a candidate, and fails when
 * Hephaestus refused it or the task failed or was cancelled, which
 * withdraws the candidate it proposed.
 */
@Injectable()
export class ExtractionProgress {
  private readonly logger = new Logger(ExtractionProgress.name);

  constructor(
    private readonly extractions: SkillExtractionsService,
    private readonly candidates: SkillCandidatesService,
    private readonly reviews: CandidateReviews,
    private readonly skills: SkillsService,
  ) {}

  @OnDomainEvent('hephaestus.skill-candidate.submitted')
  @Transactional()
  async onSubmitted(
    event: DomainEvent<HephaestusEvents.SkillCandidateSubmitted>,
  ): Promise<void> {
    const organizationId = event.organizationId!;
    const submitted = event.payload;
    const extraction = await this.extractions.lockByTask(
      organizationId,
      submitted.taskId,
    );
    const origin = {
      by: submitted.submittedBy,
      source: {
        kind: 'task' as const,
        taskId: submitted.taskId,
        executionId: submitted.executionId,
      },
    };
    if (
      extraction?.reason === 'person' &&
      extraction.candidateId &&
      !submitted.candidateId
    ) {
      // A later run of the same task proposing again: the first stands.
      this.logger.warn(
        `Curator task ${submitted.taskId} proposed a second candidate; kept ${extraction.candidateId}.`,
      );
      return;
    }
    const candidateId = submitted.candidateId ?? extraction?.candidateId;
    try {
      // As the curator's service account: who proposed it, and who opened
      // the trial version its evaluation drafts.
      const candidate = await runAsPrincipal(
        curatorPrincipal(submitted.submittedBy, organizationId),
        () =>
          candidateId
            ? this.candidates.revise(
                organizationId,
                candidateId,
                { files: submitted.files, rationale: submitted.rationale },
                origin,
              )
            : this.propose(organizationId, submitted, extraction, origin),
      );
      if (extraction) {
        extraction.candidateId = candidate.id;
        await this.extractions.save(extraction);
      }
    } catch (error) {
      if (!(error instanceof DomainError) && !isNotFound(error)) throw error;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Curator task ${submitted.taskId}'s proposal was refused: ${message}`,
      );
      if (extraction) {
        await this.extractions.end(extraction, 'failed', {
          code: (error as { code?: string }).code ?? 'NOT_FOUND',
          message,
        });
      }
    }
  }

  @OnDomainEvent('hephaestus.task.created')
  @Transactional()
  async onTaskCreated(
    event: DomainEvent<HephaestusEvents.TaskCreated>,
  ): Promise<void> {
    const extraction = await this.extractions.lockById(
      event.payload.idempotencyKey,
    );
    if (!extraction || extraction.status !== 'requested') return;
    extraction.status = 'running';
    extraction.taskId = event.payload.taskId;
    await this.extractions.save(extraction);
  }

  @OnDomainEvent('hephaestus.task.create-rejected')
  @Transactional()
  async onRejected(
    event: DomainEvent<HephaestusEvents.TaskCreateRejected>,
  ): Promise<void> {
    const extraction = await this.extractions.lockById(
      event.payload.idempotencyKey,
    );
    if (!extraction) return;
    await this.extractions.end(extraction, 'failed', {
      code: event.payload.code,
      message: event.payload.message,
    });
  }

  @OnDomainEvent('hephaestus.task.succeeded')
  @Transactional()
  async onSucceeded(
    event: DomainEvent<HephaestusEvents.TaskSucceeded>,
  ): Promise<void> {
    const extraction = await this.byTask(event);
    if (!extraction || ended(extraction)) return;
    if (extraction.failure) return;
    if (!(await this.hasCandidate(extraction))) {
      throw new CandidateNotSubmittedYetError(event.payload.taskId);
    }
    await this.extractions.end(extraction, 'succeeded');
  }

  @OnDomainEvent('hephaestus.task.failed')
  @Transactional()
  async onFailed(
    event: DomainEvent<HephaestusEvents.TaskFailed>,
  ): Promise<void> {
    await this.fail(event, {
      code: event.payload.failureReason,
      message: `The curator's task failed (${event.payload.failureReason}).`,
    });
  }

  @OnDomainEvent('hephaestus.task.cancelled')
  @Transactional()
  async onCancelled(
    event: DomainEvent<HephaestusEvents.TaskCancelled>,
  ): Promise<void> {
    await this.fail(event, {
      code: 'cancelled',
      message: 'The curator’s task was cancelled.',
    });
  }

  private async propose(
    organizationId: string,
    submitted: HephaestusEvents.SkillCandidateSubmitted,
    extraction: SkillExtractionEntity | null,
    origin: Parameters<SkillCandidatesService['propose']>[2],
  ) {
    const skillId =
      extraction?.skillId ??
      (await this.skills.byName(organizationId, submitted.skillName))?.id;
    return this.candidates.propose(
      organizationId,
      {
        ...(skillId ? { skillId } : { name: submitted.skillName }),
        agentId: extraction?.agentId ?? submitted.agentId,
        files: submitted.files,
        rationale: submitted.rationale,
      },
      origin,
    );
  }

  /** Whether the task's candidate is in; recorded on the extraction when found. */
  private async hasCandidate(
    extraction: SkillExtractionEntity,
  ): Promise<boolean> {
    if (extraction.reason === 'person' && extraction.candidateId) return true;
    const [candidate] = await this.candidates.proposedByTask(
      extraction.organizationId,
      extraction.taskId!,
    );
    if (!candidate) return false;
    extraction.candidateId = candidate.id;
    return true;
  }

  private async fail(
    event: DomainEvent<{ taskId: string }>,
    failure: { code: string; message: string },
  ): Promise<void> {
    const extraction = await this.byTask(event);
    if (!extraction) return;
    if (extraction.reason === 'person') {
      // A failed curator leaves no candidate behind.
      for (const candidate of await this.candidates.proposedByTask(
        extraction.organizationId,
        event.payload.taskId,
      )) {
        if (!this.candidates.isEnded(candidate)) {
          await this.reviews.withdraw(
            extraction.organizationId,
            candidate.id,
            extraction.requestedBy,
          );
        }
      }
    }
    await this.extractions.end(extraction, 'failed', failure);
  }

  private byTask(
    event: DomainEvent<{ taskId: string }>,
  ): Promise<SkillExtractionEntity | null> {
    return this.extractions.lockByTask(
      event.organizationId!,
      event.payload.taskId,
    );
  }
}

function ended(extraction: SkillExtractionEntity): boolean {
  return extraction.status === 'succeeded' || extraction.status === 'failed';
}

function isNotFound(error: unknown): boolean {
  return (error as { status?: number }).status === 404;
}

/** The curator's service account, acting outside a request. */
function curatorPrincipal(sub: string, organizationId: string): Principal {
  return {
    sub,
    subType: 'service_account',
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
    scopes: [],
  };
}
