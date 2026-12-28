import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { AgentsService } from '@agora/agents';
import {
  AccessControl,
  AgoraEvents,
  findPage,
  mapPage,
  Transactional,
  type ApiTypes,
  type Page,
  type PageRequest,
  type KriterionEvents,
} from '@agora/core';
import { SkillsService } from '@agora/skills';

import {
  SkillEvolutionNotConfiguredError,
  SkillExtractionInvalidError,
} from './candidates.errors.js';
import type { SkillCandidateEntity } from './skill-candidate.entity.js';
import type { SkillCandidateRevisionEntity } from './skill-candidate-revision.entity.js';
import { SkillEvolutionSettingsService } from './skill-evolution-settings.service.js';
import { SkillExtractionEntity } from './skill-extraction.entity.js';

const WEEK_MS = 7 * 86_400_000;

/** Who asked for an extraction a signal started. */
export const SIGNALS_REQUESTED_BY = 'kriterion';

/** What became of a signal. */
export type SignalOutcome =
  | 'started'
  | 'not_configured'
  | 'not_taken'
  | 'weekly_limit'
  | 'under_way'
  | 'agent_unavailable';

/** What a revision's brief carries of the candidate's current SKILL.md. */
const MAX_SKILL_MD_IN_NOTES = 16 * 1024;

/**
 * A curator's extractions (../../../../docs/skill-evolution.md, The
 * extraction task): finished tasks handed to the organization's curator,
 * as a `task.create` command to Hephaestus from the settings' curator
 * template, in the learning project, as the settings' service account,
 * with the tasks as its `evidence`. Hephaestus checks the evidence
 * (the organization's, finished) and answers with `task.created` or
 * `task.create-rejected`; `ExtractionProgress` follows it from there. The
 * extraction is its events' aggregate.
 */
@Injectable()
export class SkillExtractionsService {
  constructor(
    @InjectRepository(SkillExtractionEntity)
    private readonly extractions: Repository<SkillExtractionEntity>,
    private readonly settings: SkillEvolutionSettingsService,
    private readonly access: AccessControl,
    private readonly agents: AgentsService,
    private readonly skills: SkillsService,
    private readonly events: AgoraEvents,
  ) {}

  /**
   * A person's request: they must read the tasks (`task:read` in their
   * project, from their token), the agent be active and published, the
   * skill (when named) the organization's and not archived.
   */
  @Transactional()
  async request(
    organizationId: string,
    dto: ApiTypes.SkillExtractionRequest,
  ): Promise<ApiTypes.SkillExtraction> {
    this.access.assertProjectPermission(dto.projectId, 'task:read');
    const [agent] = await this.agentsOf(organizationId, dto.agentId);
    let skillName: string | null = null;
    if (dto.skillId) {
      const skill = await this.skills.get(organizationId, dto.skillId);
      if (skill.status === 'archived') {
        throw new SkillExtractionInvalidError(
          `Skill ${skill.name} is archived.`,
        );
      }
      skillName = skill.name;
    }
    const extraction = this.entity(organizationId, {
      reason: 'person',
      agentId: dto.agentId,
      skillId: dto.skillId ?? null,
      candidateId: null,
      evidenceProjectId: dto.projectId,
      evidenceTaskIds: [...new Set(dto.taskIds)],
      note: dto.note?.trim() || null,
      requestedBy: this.access.principal().sub,
    });
    await this.start(extraction, {
      agentName: agent.name,
      skill: skillName ?? 'a new skill',
      notes: extraction.note ?? 'None.',
    });
    return toResponse(extraction);
  }

  /**
   * A reviewer requested changes to a curator's candidate: the curator
   * revises it, from the revision's evidence (the task it came from), with
   * the comments and the candidate's SKILL.md in its brief. Nothing when
   * skill evolution was turned off since.
   */
  async startRevision(
    candidate: SkillCandidateEntity,
    revision: SkillCandidateRevisionEntity,
    comments: ApiTypes.SkillCandidateComment[],
  ): Promise<void> {
    const settings = await this.settings.of(candidate.organizationId);
    if (!configured(settings) || !revision.source.taskId) return;
    const [agent] = await this.agentsOf(
      candidate.organizationId,
      candidate.agentId,
    ).catch(() => [null]);
    if (!agent) return;
    // The evidence the candidate came from, else the curator's own task.
    const earlier = await this.extractions.findOneBy({
      organizationId: candidate.organizationId,
      taskId: revision.source.taskId,
    });
    const extraction = this.entity(candidate.organizationId, {
      reason: 'revision',
      agentId: candidate.agentId,
      skillId: candidate.skillId,
      candidateId: candidate.id,
      evidenceProjectId: earlier?.evidenceProjectId ?? settings.projectId!,
      evidenceTaskIds: earlier?.evidenceTaskIds ?? [revision.source.taskId],
      note: null,
      requestedBy: this.access.principal().sub,
    });
    const skillMd =
      (revision.files ?? []).find((file) => file.path === 'SKILL.md')
        ?.content ?? '';
    await this.start(extraction, {
      agentName: agent.name,
      skill: candidate.name,
      notes: revisionNotes(candidate, revision, comments, skillMd),
    });
  }

  /**
   * Kriterion's signal (../../../../docs/skill-evolution.md, Signals),
   * started when the settings take it: `extractFrom` names its kind, fewer
   * than `maxExtractionsPerWeek` were started by signals in the seven days
   * before (counted under the settings' row lock), the agent is active and
   * published, the skill (to improve) not archived, and no extraction from
   * a signal for the same agent and skill is still under way. Why it
   * wasn't is returned, never thrown: a signal is a suggestion.
   */
  async fromSignal(
    organizationId: string,
    signal: {
      reason: 'opportunity' | 'struggling';
      agentId: string;
      skillId: string | null;
      skillName: string | null;
      projectId: string;
      taskIds: string[];
      /** An opportunity's other tasks: Kriterion makes its target suite from them. */
      suiteTaskIds?: string[];
      /** Names the target suite. */
      suiteName?: string;
      note: string;
    },
  ): Promise<SignalOutcome> {
    const settings = await this.settings.lockOf(organizationId);
    if (!configured(settings)) return 'not_configured';
    const kind =
      signal.reason === 'opportunity' ? 'opportunities' : 'struggling';
    if (!settings.extractFrom.includes(kind)) return 'not_taken';
    const since = new Date(Date.now() - WEEK_MS);
    const recent = await this.extractions
      .createQueryBuilder('extraction')
      .where('extraction.organization_id = :organizationId', { organizationId })
      .andWhere(`extraction.reason IN ('opportunity', 'struggling')`)
      .andWhere('extraction.created_at >= :since', { since })
      .getCount();
    if (recent >= settings.maxExtractionsPerWeek) return 'weekly_limit';
    const underWay = await this.extractions
      .createQueryBuilder('extraction')
      .where('extraction.organization_id = :organizationId', { organizationId })
      .andWhere(`extraction.reason IN ('opportunity', 'struggling')`)
      .andWhere(`extraction.status IN ('requested', 'running')`)
      .andWhere('extraction.agent_id = :agentId', { agentId: signal.agentId })
      .andWhere(
        signal.skillId
          ? 'extraction.skill_id = :skillId'
          : 'extraction.skill_id IS NULL',
        { skillId: signal.skillId },
      )
      .getCount();
    if (underWay > 0) return 'under_way';
    const agent = await this.agentsOf(organizationId, signal.agentId)
      .then(([state]) => state)
      .catch(() => null);
    if (!agent) return 'agent_unavailable';
    const extraction = this.entity(organizationId, {
      reason: signal.reason,
      agentId: signal.agentId,
      skillId: signal.skillId,
      candidateId: null,
      evidenceProjectId: signal.projectId,
      evidenceTaskIds: [...new Set(signal.taskIds)].slice(0, 20),
      note: signal.note,
      requestedBy: SIGNALS_REQUESTED_BY,
    });
    const evidence = new Set(extraction.evidenceTaskIds);
    const suiteTaskIds = [...new Set(signal.suiteTaskIds ?? [])]
      .filter((taskId) => !evidence.has(taskId))
      .slice(0, 100);
    if (suiteTaskIds.length > 0) {
      extraction.targetSuiteCommandId = uuidv7();
    }
    await this.start(extraction, {
      agentName: agent.name,
      skill: signal.skillName ?? 'a new skill',
      notes: signal.note,
    });
    if (extraction.targetSuiteCommandId) {
      // The new skill's target suite, from the work it should do well:
      // never the evidence it's learned from.
      await this.events.send<KriterionEvents.SuiteCreateFromTasks>(
        'kriterion',
        {
          eventId: extraction.targetSuiteCommandId,
          eventType: 'suite.create-from-tasks',
          aggregateId: extraction.id,
          aggregateVersion: 1,
          organizationId: extraction.organizationId,
          payload: {
            name: (signal.suiteName ?? `Opportunity for ${agent.name}`).slice(
              0,
              200,
            ),
            description: `Made from the other tasks of Kriterion's opportunity, for the candidate of extraction ${extraction.id}.`,
            taskIds: suiteTaskIds,
            exclude: [...evidence],
          },
        },
      );
    }
    return 'started';
  }

  settingsOf(organizationId: string) {
    return this.settings.of(organizationId);
  }

  async list(
    organizationId: string,
    query: PageRequest & { status?: ApiTypes.SkillExtractionStatus },
  ): Promise<Page<ApiTypes.SkillExtraction>> {
    const page = await findPage(
      this.extractions,
      {
        where: {
          organizationId,
          ...(query.status ? { status: query.status } : {}),
        },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      query,
    );
    return mapPage(page, toResponse);
  }

  async get(
    organizationId: string,
    extractionId: string,
  ): Promise<ApiTypes.SkillExtraction> {
    const entity = await this.extractions.findOneBy({
      organizationId,
      id: extractionId,
    });
    if (!entity) {
      throw new NotFoundException(
        `Skill extraction ${extractionId} not found.`,
      );
    }
    return toResponse(entity);
  }

  // ---- for ExtractionProgress ----------------------------------------

  /** The extraction whose command this was (its ID the idempotency key), locked. */
  async lockById(id: string): Promise<SkillExtractionEntity | null> {
    return this.extractions.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /**
   * The tasks a candidate was learned from: the evidence of the
   * extractions that proposed or revised it, and of the curator's task that
   * proposed this revision (its extraction isn't linked to the candidate
   * yet while the candidate is made). Held out of its comparisons.
   */
  async evidenceOf(
    organizationId: string,
    candidateId: string,
    sourceTaskId: string | null,
  ): Promise<string[]> {
    const rows = await this.extractions.find({
      where: [
        { organizationId, candidateId },
        ...(sourceTaskId ? [{ organizationId, taskId: sourceTaskId }] : []),
      ],
      select: { id: true, evidenceTaskIds: true },
    });
    return [...new Set(rows.flatMap((row) => row.evidenceTaskIds))].slice(
      0,
      100,
    );
  }

  /**
   * Kriterion made an opportunity's target suite: kept on its extraction
   * (found by the command's ID; anyone else's answers are ignored).
   */
  async recordTargetSuite(
    organizationId: string,
    commandId: string,
    suiteId: string,
  ): Promise<boolean> {
    const extraction = await this.extractions.findOne({
      where: { organizationId, targetSuiteCommandId: commandId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!extraction || extraction.targetSuiteId) return false;
    extraction.targetSuiteId = suiteId;
    await this.save(extraction);
    return true;
  }

  /**
   * The target suite of the extractions that proposed or revised a
   * candidate (and of the curator's task behind a revision), or null.
   */
  async targetSuiteOf(
    organizationId: string,
    candidateId: string,
    sourceTaskId: string | null,
  ): Promise<string | null> {
    const rows = await this.extractions.find({
      where: [
        { organizationId, candidateId },
        ...(sourceTaskId ? [{ organizationId, taskId: sourceTaskId }] : []),
      ],
      select: { id: true, targetSuiteId: true, createdAt: true },
      order: { createdAt: 'ASC' },
    });
    return rows.find((row) => row.targetSuiteId)?.targetSuiteId ?? null;
  }

  /** The extraction a curator's task belongs to, locked. */
  async lockByTask(
    organizationId: string,
    taskId: string,
  ): Promise<SkillExtractionEntity | null> {
    return this.extractions.findOne({
      where: { organizationId, taskId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async save(extraction: SkillExtractionEntity): Promise<void> {
    extraction.updatedAt = new Date();
    await this.extractions.save(extraction);
  }

  /** Succeeded or failed, once; `skill-extraction.ended`. */
  async end(
    extraction: SkillExtractionEntity,
    status: 'succeeded' | 'failed',
    failure: { code: string; message: string } | null = null,
  ): Promise<void> {
    if (extraction.status === 'succeeded' || extraction.status === 'failed') {
      return;
    }
    extraction.status = status;
    extraction.failure = failure;
    await this.save(extraction);
    await this.events.emit({
      eventType: 'skill-extraction.ended',
      aggregateId: extraction.id,
      aggregateVersion: 2,
      organizationId: extraction.organizationId,
      payload: {
        extractionId: extraction.id,
        status,
        taskId: extraction.taskId,
        candidateId: extraction.candidateId,
        failureCode: failure?.code ?? null,
      },
    });
  }

  // ---- internals -------------------------------------------------------

  private async agentsOf(organizationId: string, agentId: string) {
    await this.agents.findById(organizationId, agentId);
    const states = await this.agents.statesOf(organizationId, [agentId]);
    if (states[0].status !== 'active' || !states[0].latestVersionId) {
      throw new SkillExtractionInvalidError(
        `Agent ${states[0].name} must be active and published to curate a skill for.`,
      );
    }
    return states;
  }

  private entity(
    organizationId: string,
    fields: Pick<
      SkillExtractionEntity,
      | 'reason'
      | 'agentId'
      | 'skillId'
      | 'candidateId'
      | 'evidenceProjectId'
      | 'evidenceTaskIds'
      | 'note'
      | 'requestedBy'
    >,
  ): SkillExtractionEntity {
    const now = new Date();
    return Object.assign(new SkillExtractionEntity(), {
      id: uuidv7(),
      organizationId,
      status: 'requested',
      taskId: null,
      failure: null,
      targetSuiteCommandId: null,
      targetSuiteId: null,
      createdAt: now,
      updatedAt: now,
      ...fields,
    } satisfies SkillExtractionEntity);
  }

  /** Saved, announced and the curator's task asked of Hephaestus. */
  private async start(
    extraction: SkillExtractionEntity,
    brief: { agentName: string; skill: string; notes: string },
  ): Promise<void> {
    const settings = await this.settings.of(extraction.organizationId);
    if (!configured(settings)) {
      throw new SkillEvolutionNotConfiguredError(
        'Skill evolution needs to be on, with a learning project, a service account and the curator’s task template (curatorTemplateId).',
      );
    }
    await this.extractions.insert(
      extraction as Parameters<Repository<SkillExtractionEntity>['insert']>[0],
    );
    await this.events.emit({
      eventType: 'skill-extraction.requested',
      aggregateId: extraction.id,
      aggregateVersion: 1,
      organizationId: extraction.organizationId,
      payload: {
        extractionId: extraction.id,
        reason: extraction.reason,
        agentId: extraction.agentId,
        skillId: extraction.skillId,
        candidateId: extraction.candidateId,
        evidenceTaskIds: extraction.evidenceTaskIds,
        requestedBy: extraction.requestedBy,
      },
    });
    await this.events.send('hephaestus', {
      eventId: extraction.id,
      eventType: 'task.create',
      aggregateId: extraction.id,
      aggregateVersion: 1,
      organizationId: extraction.organizationId,
      projectId: settings.projectId,
      payload: {
        template: {
          templateId: settings.curatorTemplateId,
          serviceAccountId: settings.serviceAccountId,
          inputs: {
            agentId: extraction.agentId,
            agentName: brief.agentName,
            skill: brief.skill,
            reason: extraction.reason,
            candidateId: extraction.candidateId ?? 'none',
            notes: brief.notes,
          },
          evidence: { taskIds: extraction.evidenceTaskIds },
        },
      },
    });
  }
}

function configured(
  settings: Awaited<ReturnType<SkillEvolutionSettingsService['of']>>,
): boolean {
  return Boolean(
    settings.enabled &&
    settings.projectId &&
    settings.serviceAccountId &&
    settings.curatorTemplateId,
  );
}

/** A revision's brief: what to change, and the SKILL.md it changes. */
export function revisionNotes(
  candidate: Pick<SkillCandidateEntity, 'id' | 'name' | 'latestRevision'>,
  revision: Pick<SkillCandidateRevisionEntity, 'files'>,
  comments: readonly ApiTypes.SkillCandidateComment[],
  skillMd: string,
): string {
  const lines = comments.map((comment) => {
    const where = comment.path
      ? `${comment.path}${comment.line ? `:${comment.line}` : ''}: `
      : '';
    return `- ${where}${comment.body}`;
  });
  const shown =
    skillMd.length > MAX_SKILL_MD_IN_NOTES
      ? `${skillMd.slice(0, MAX_SKILL_MD_IN_NOTES)}\n…(shortened)`
      : skillMd;
  return [
    `Revise candidate ${candidate.id} (skill ${candidate.name}, revision ${candidate.latestRevision}): propose it again with candidateId ${candidate.id}.`,
    '',
    'The reviewer asked for these changes:',
    ...(lines.length ? lines : ['- (no comments)']),
    '',
    `Its files: ${(revision.files ?? []).map((file) => file.path).join(', ')}.`,
    'Its SKILL.md now:',
    '',
    shown,
  ].join('\n');
}

function toResponse(entity: SkillExtractionEntity): ApiTypes.SkillExtraction {
  return {
    id: entity.id,
    organizationId: entity.organizationId,
    reason: entity.reason,
    status: entity.status,
    agentId: entity.agentId,
    skillId: entity.skillId,
    candidateId: entity.candidateId,
    evidence: {
      projectId: entity.evidenceProjectId,
      taskIds: entity.evidenceTaskIds,
    },
    note: entity.note,
    taskId: entity.taskId,
    failure: entity.failure,
    requestedBy: entity.requestedBy,
    targetSuiteId: entity.targetSuiteId,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}
