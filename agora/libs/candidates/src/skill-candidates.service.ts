import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  AccessControl,
  AgoraEvents,
  findPage,
  mapPage,
  Transactional,
  type AgoraEventPayloads,
  type AgoraEventType,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@agora/core';

import { checkRevision } from './candidate-checks.js';
import { allEnded, settle } from './candidate-evaluation.js';
import { CandidateMapper } from './candidate.mapper.js';
import { CandidateSubjects, type Subject } from './candidate-subjects.js';
import { CandidateTrials } from './candidate-trials.js';
import { SkillCandidateTransitionError } from './candidates.errors.js';
import { SkillCandidateRevisionEntity } from './skill-candidate-revision.entity.js';
import { SkillCandidateEntity } from './skill-candidate.entity.js';

/**
 * Who a revision comes from: a person (the request's principal) or a
 * curator's task (Hephaestus's `skill-candidate.submitted`, no request).
 */
export interface RevisionOrigin {
  by: string;
  source: ApiTypes.SkillCandidateSource;
}

/** A candidate's states once nothing more happens to it. */
const ENDED: readonly ApiTypes.SkillCandidateStatus[] = [
  'check_failed',
  'approved',
  'rejected',
  'withdrawn',
];

/**
 * Skill candidates (../../../../docs/skill-evolution.md): a skill, or a
 * skill's next version, proposed for one agent, checked when it's proposed
 * and on each revision, evaluated (`CandidateTrials`) and decided by people
 * (`CandidateReviews`). The candidate is its events' aggregate, its
 * `version` their `aggregateVersion`.
 */
@Injectable()
export class SkillCandidatesService {
  constructor(
    @InjectRepository(SkillCandidateEntity)
    private readonly candidates: Repository<SkillCandidateEntity>,
    @InjectRepository(SkillCandidateRevisionEntity)
    private readonly revisions: Repository<SkillCandidateRevisionEntity>,
    private readonly mapper: CandidateMapper,
    private readonly access: AccessControl,
    private readonly subjects: CandidateSubjects,
    private readonly trials: CandidateTrials,
    private readonly events: AgoraEvents,
  ) {}

  @Transactional()
  async propose(
    organizationId: string,
    dto: ApiTypes.ProposeSkillCandidateRequest,
    origin: RevisionOrigin = this.personOrigin(),
  ): Promise<ApiTypes.SkillCandidateResponse> {
    const subject = await this.subjects.resolve(organizationId, dto);
    const now = new Date();
    const by = origin.by;
    const candidate: SkillCandidateEntity = Object.assign(
      new SkillCandidateEntity(),
      {
        id: uuidv7(),
        organizationId,
        skillId: subject.skillId,
        name: subject.name,
        baseVersion: subject.baseVersion,
        agentId: dto.agentId,
        status: 'evaluating',
        latestRevision: 1,
        skillVersion: null,
        draftedAgentVersionIds: [],
        version: 0,
        createdBy: by,
        createdAt: now,
        updatedAt: now,
      } satisfies SkillCandidateEntity,
    );
    await this.candidates.insert(
      candidate as Parameters<Repository<SkillCandidateEntity>['insert']>[0],
    );
    return this.addRevision(
      candidate,
      subject,
      dto.files,
      dto.rationale,
      origin,
    );
  }

  /** The next revision, only after changes were requested. */
  @Transactional()
  async revise(
    organizationId: string,
    candidateId: string,
    dto: ApiTypes.ReviseSkillCandidateRequest,
    origin: RevisionOrigin = this.personOrigin(),
  ): Promise<ApiTypes.SkillCandidateResponse> {
    const candidate = await this.lock(organizationId, candidateId);
    if (candidate.status !== 'changes_requested') {
      throw new SkillCandidateTransitionError(
        candidateId,
        candidate.status,
        'revised',
      );
    }
    const subject = await this.subjects.resolve(organizationId, {
      ...(candidate.skillId
        ? { skillId: candidate.skillId }
        : { name: candidate.name }),
      agentId: candidate.agentId,
    });
    candidate.latestRevision += 1;
    return this.addRevision(
      candidate,
      subject,
      dto.files,
      dto.rationale,
      origin,
    );
  }

  /** The candidates a task's revisions came from (a curator's). */
  async proposedByTask(
    organizationId: string,
    taskId: string,
  ): Promise<SkillCandidateEntity[]> {
    const revisions = await this.revisions
      .createQueryBuilder('revision')
      .where('revision.organizationId = :organizationId', { organizationId })
      .andWhere(`revision.source->>'taskId' = :taskId`, { taskId })
      .getMany();
    const ids = [...new Set(revisions.map((revision) => revision.candidateId))];
    return ids.length
      ? this.candidates.find({
          where: ids.map((id) => ({ organizationId, id })),
        })
      : [];
  }

  private personOrigin(): RevisionOrigin {
    return {
      by: this.access.principal().sub,
      source: { kind: 'person', taskId: null, executionId: null },
    };
  }

  async list(
    organizationId: string,
    query: PageRequest & {
      status?: ApiTypes.SkillCandidateStatus;
      skillId?: string;
      agentId?: string;
    },
  ): Promise<Page<ApiTypes.SkillCandidateResponse>> {
    const page = await findPage(
      this.candidates,
      {
        where: {
          organizationId,
          ...(query.status ? { status: query.status } : {}),
          ...(query.skillId ? { skillId: query.skillId } : {}),
          ...(query.agentId ? { agentId: query.agentId } : {}),
        },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      query,
    );
    const revisions = page.items.length
      ? await this.revisions.find({
          where: page.items.map((candidate) => ({
            candidateId: candidate.id,
            revision: candidate.latestRevision,
          })),
        })
      : [];
    const comparisons = new Map<
      string,
      Awaited<ReturnType<CandidateTrials['comparisonsOf']>>
    >();
    for (const candidate of page.items) {
      comparisons.set(
        candidate.id,
        await this.trials.comparisonsOf(candidate.id, [
          candidate.latestRevision,
        ]),
      );
    }
    return mapPage(page, (candidate) =>
      this.mapper.toResponse(
        candidate,
        revisions.find((revision) => revision.candidateId === candidate.id)!,
        comparisons.get(candidate.id)!,
        false,
      ),
    );
  }

  async get(
    organizationId: string,
    candidateId: string,
  ): Promise<ApiTypes.SkillCandidateResponse> {
    return this.respond(await this.load(organizationId, candidateId));
  }

  async listRevisions(
    organizationId: string,
    candidateId: string,
  ): Promise<ApiTypes.SkillCandidateRevisionList> {
    const candidate = await this.load(organizationId, candidateId);
    const revisions = await this.revisions.find({
      where: { candidateId: candidate.id },
      order: { revision: 'DESC' },
    });
    const comparisons = await this.trials.comparisonsOf(candidate.id);
    return {
      items: revisions.map((revision) =>
        this.mapper.toRevision(revision, comparisons, false),
      ),
    };
  }

  async getRevision(
    organizationId: string,
    candidateId: string,
    revision: number,
  ): Promise<ApiTypes.SkillCandidateRevision> {
    const candidate = await this.load(organizationId, candidateId);
    const entity = await this.revisionOf(candidate.id, revision, true);
    if (!entity) {
      throw new NotFoundException(
        `Revision ${revision} of skill candidate ${candidateId} not found.`,
      );
    }
    return this.mapper.toRevision(
      entity,
      await this.trials.comparisonsOf(candidate.id, [revision]),
      true,
    );
  }

  /**
   * Once all of a revision's comparisons have ended (`CandidateProgress`),
   * under the candidate's lock: `ready` or `below_bar` by the organization's
   * bar, and `skill-candidate.evaluated`. Nothing for a revision no longer
   * evaluating.
   */
  @Transactional()
  async settleEvaluation(
    organizationId: string,
    candidateId: string,
    revision: number,
  ): Promise<void> {
    const candidate = await this.lock(organizationId, candidateId);
    if (
      candidate.status !== 'evaluating' ||
      candidate.latestRevision !== revision
    ) {
      return;
    }
    const comparisons = await this.trials.comparisonsOf(candidateId, [
      revision,
    ]);
    if (!allEnded(comparisons)) return;
    const { bar } = await this.trials.settingsOf(organizationId);
    const settled = settle(comparisons, bar);
    const entity = (await this.revisionOf(candidateId, revision))!;
    entity.evaluation = {
      status: 'evaluated',
      reason: null,
      meetsBar: settled.meetsBar,
      complete: settled.complete,
    };
    await this.revisions.save(entity);
    candidate.status = settled.status;
    await this.emitEvaluated(candidate, entity, comparisons);
    await this.save(candidate);
  }

  // ---- for CandidateReviews and CandidateProgress -------------------------

  /** The candidate, its row locked until the transaction ends. */
  async lock(
    organizationId: string,
    candidateId: string,
  ): Promise<SkillCandidateEntity> {
    return this.load(organizationId, candidateId, true);
  }

  /** The latest revision, with its files when asked. */
  async latest(
    candidate: SkillCandidateEntity,
    withFiles = false,
  ): Promise<SkillCandidateRevisionEntity> {
    return (await this.revisionOf(
      candidate.id,
      candidate.latestRevision,
      withFiles,
    ))!;
  }

  async saveRevision(revision: SkillCandidateRevisionEntity): Promise<void> {
    await this.revisions.save(revision);
  }

  async save(candidate: SkillCandidateEntity): Promise<void> {
    candidate.updatedAt = new Date();
    await this.candidates.save(candidate);
  }

  /** One of the candidate's events, at its next version. */
  async emitFor<T extends AgoraEventType>(
    candidate: SkillCandidateEntity,
    eventType: T,
    payload: AgoraEventPayloads[T],
  ): Promise<void> {
    candidate.version += 1;
    // In the learning project, where Kairos's automations on it can fire.
    const { projectId } = await this.trials.settingsOf(
      candidate.organizationId,
    );
    await this.events.emit({
      eventType,
      aggregateId: candidate.id,
      aggregateVersion: candidate.version,
      organizationId: candidate.organizationId,
      projectId,
      payload,
    });
  }

  async respond(
    candidate: SkillCandidateEntity,
  ): Promise<ApiTypes.SkillCandidateResponse> {
    return this.mapper.toResponse(
      candidate,
      await this.latest(candidate, true),
      await this.trials.comparisonsOf(candidate.id, [candidate.latestRevision]),
      true,
    );
  }

  isEnded(candidate: SkillCandidateEntity): boolean {
    return ENDED.includes(candidate.status);
  }

  // ---- revisions ------------------------------------------------------

  /**
   * A revision, checked: errors end the candidate (`check_failed`);
   * otherwise its evaluation starts, or it's `ready` unevaluated.
   */
  private async addRevision(
    candidate: SkillCandidateEntity,
    subject: Subject,
    files: ApiTypes.SkillFile[],
    rationale: string,
    origin: RevisionOrigin,
  ): Promise<ApiTypes.SkillCandidateResponse> {
    const checked = checkRevision(files, subject);
    const by = origin.by;
    const revision: SkillCandidateRevisionEntity = Object.assign(
      new SkillCandidateRevisionEntity(),
      {
        id: uuidv7(),
        candidateId: candidate.id,
        organizationId: candidate.organizationId,
        revision: candidate.latestRevision,
        description: checked.description,
        rationale,
        files,
        fileCount: files.length,
        sizeBytes: checked.sizeBytes,
        checks: checked.checks,
        trialAgentVersionId: null,
        evaluation: {
          status: 'not_evaluated',
          reason: null,
          meetsBar: null,
          complete: false,
        },
        review: null,
        source: origin.source,
        proposedBy: by,
        createdAt: new Date(),
      } satisfies SkillCandidateRevisionEntity,
    );
    await this.revisions.insert(
      revision as Parameters<
        Repository<SkillCandidateRevisionEntity>['insert']
      >[0],
    );
    await this.emitFor(candidate, 'skill-candidate.proposed', {
      candidateId: candidate.id,
      revision: revision.revision,
      skillId: candidate.skillId,
      name: candidate.name,
      baseVersion: candidate.baseVersion,
      agentId: candidate.agentId,
      source: revision.source,
      proposedBy: by,
    });

    const failed = checked.checks.errors.length > 0;
    let started = null;
    if (!failed) {
      started = await this.trials.start(
        candidate,
        revision.revision,
        revision.source.taskId,
      );
      revision.trialAgentVersionId = started.trialAgentVersionId;
      revision.evaluation = started.evaluation;
      await this.revisions.save(revision);
    }
    candidate.status = failed
      ? 'check_failed'
      : started!.trialAgentVersionId
        ? 'evaluating'
        : 'ready';
    const codes = (checks: ApiTypes.SkillCandidateCheck[]) =>
      checks.map((check) => ({ code: check.code, path: check.path }));
    await this.emitFor(candidate, 'skill-candidate.checked', {
      candidateId: candidate.id,
      revision: revision.revision,
      status: candidate.status as 'check_failed' | 'evaluating' | 'ready',
      errors: codes(checked.checks.errors),
      warnings: codes(checked.checks.warnings),
    });
    if (started?.trialAgentVersionId) {
      await this.emitFor(candidate, 'skill-candidate.trial-opened', {
        candidateId: candidate.id,
        revision: revision.revision,
        revisionId: revision.id,
        skillId: candidate.skillId,
        name: candidate.name,
        description: revision.description,
        files,
        fileCount: revision.fileCount,
        sizeBytes: revision.sizeBytes,
        trialAgentVersionId: started.trialAgentVersionId,
      });
    } else if (started) {
      await this.emitEvaluated(candidate, revision, []);
    }
    await this.save(candidate);
    return this.mapper.toResponse(
      candidate,
      revision,
      await this.trials.comparisonsOf(candidate.id, [revision.revision]),
      true,
    );
  }

  private async emitEvaluated(
    candidate: SkillCandidateEntity,
    revision: SkillCandidateRevisionEntity,
    comparisons: Awaited<ReturnType<CandidateTrials['comparisonsOf']>>,
  ): Promise<void> {
    const evaluation = this.mapper.toEvaluation(revision, comparisons);
    await this.emitFor(candidate, 'skill-candidate.evaluated', {
      candidateId: candidate.id,
      revision: revision.revision,
      skillId: candidate.skillId,
      name: candidate.name,
      agentId: candidate.agentId,
      status: candidate.status as 'ready' | 'below_bar',
      evaluation:
        evaluation.status === 'evaluated' ? 'evaluated' : 'not_evaluated',
      reason: evaluation.reason,
      meetsBar: evaluation.meetsBar,
      complete: evaluation.complete,
      comparisons: evaluation.comparisons.map((comparison) => ({
        role: comparison.role,
        suiteId: comparison.suiteId,
        comparisonId: comparison.comparisonId,
        status: comparison.status,
        verdicts: comparison.verdicts,
      })),
    });
  }

  private async revisionOf(
    candidateId: string,
    revision: number,
    withFiles = false,
  ): Promise<SkillCandidateRevisionEntity | null> {
    const query = this.revisions
      .createQueryBuilder('revision')
      .where({ candidateId, revision });
    if (withFiles) query.addSelect('revision.files');
    return query.getOne();
  }

  private async load(
    organizationId: string,
    candidateId: string,
    lock = false,
  ): Promise<SkillCandidateEntity> {
    const entity = await this.candidates.findOne({
      where: { organizationId, id: candidateId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Skill candidate ${candidateId} not found.`);
    }
    return entity;
  }
}
