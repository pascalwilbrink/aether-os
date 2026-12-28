import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { AgentVersionsService, AgentsService } from '@agora/agents';
import { AgoraEvents, Transactional, type KriterionEvents } from '@agora/core';
import { SkillsService } from '@agora/skills';

import { splitUsd } from './candidate-evaluation.js';
import { SkillCandidateComparisonEntity } from './skill-candidate-comparison.entity.js';
import { SkillExtractionsService } from './skill-extractions.service.js';
import type { RevisionEvaluation } from './skill-candidate-revision.entity.js';
import type { SkillCandidateEntity } from './skill-candidate.entity.js';
import {
  SkillEvolutionSettingsService,
  type ResolvedSettings,
} from './skill-evolution-settings.service.js';

/** What starting a revision's evaluation did. */
export interface TrialStart {
  trialAgentVersionId: string | null;
  evaluation: RevisionEvaluation;
}

/**
 * A revision's evaluation (../../../../docs/skill-evolution.md, Evaluation):
 * a trial version of the target agent (its published version, the skill
 * replaced by the revision or added), and one Kriterion comparison of it
 * against the published version per suite: the skill's target suite and
 * the agent's regression suite. Without settings turned on, or without a
 * suite, nothing is evaluated.
 */
@Injectable()
export class CandidateTrials {
  constructor(
    @InjectRepository(SkillCandidateComparisonEntity)
    private readonly comparisons: Repository<SkillCandidateComparisonEntity>,
    private readonly settings: SkillEvolutionSettingsService,
    private readonly versions: AgentVersionsService,
    private readonly agents: AgentsService,
    private readonly skills: SkillsService,
    private readonly extractions: SkillExtractionsService,
    private readonly events: AgoraEvents,
  ) {}

  settingsOf(organizationId: string): Promise<ResolvedSettings> {
    return this.settings.of(organizationId);
  }

  @Transactional()
  async start(
    candidate: SkillCandidateEntity,
    revision: number,
    sourceTaskId: string | null = null,
  ): Promise<TrialStart> {
    const organizationId = candidate.organizationId;
    const settings = await this.settings.of(organizationId);
    const notEvaluated = (reason: 'disabled' | 'no_suites'): TrialStart => ({
      trialAgentVersionId: null,
      evaluation: {
        status: 'not_evaluated',
        reason,
        meetsBar: null,
        complete: false,
      },
    });
    if (
      !settings.enabled ||
      !settings.projectId ||
      !settings.serviceAccountId
    ) {
      return notEvaluated('disabled');
    }
    const suites = [
      {
        role: 'target' as const,
        // The skill's own suite, else (a new skill from an opportunity)
        // the one Kriterion made from the opportunity's other tasks.
        suiteId:
          (await this.skills.evaluationSuiteOf(
            organizationId,
            candidate.skillId,
          )) ??
          (await this.extractions.targetSuiteOf(
            organizationId,
            candidate.id,
            sourceTaskId,
          )),
      },
      {
        role: 'regression' as const,
        suiteId: await this.agents.regressionSuiteOf(
          organizationId,
          candidate.agentId,
        ),
      },
    ].filter(
      (suite): suite is { role: 'target' | 'regression'; suiteId: string } =>
        Boolean(suite.suiteId),
    );
    if (suites.length === 0) {
      return notEvaluated('no_suites');
    }

    const [agent] = await this.agents.statesOf(organizationId, [
      candidate.agentId,
    ]);
    const pin = {
      name: candidate.name,
      version: String(candidate.baseVersion ?? 0),
      enabled: true,
      candidate: { id: candidate.id, revision },
    };
    const trial = await this.versions.createDerived(
      organizationId,
      candidate.agentId,
      (skills) =>
        skills.some((skill) => skill.name === candidate.name)
          ? skills.map((skill) => (skill.name === candidate.name ? pin : skill))
          : [...skills, pin],
    );
    await this.versions.openTrial(organizationId, candidate.agentId, trial.id);

    // What the candidate was learned from isn't what it's judged on.
    const heldOutTaskIds = await this.extractions.evidenceOf(
      organizationId,
      candidate.id,
      sourceTaskId,
    );
    const maxCostUsd = splitUsd(settings.maxEvaluationCostUsd, suites.length);
    for (const suite of suites) {
      const row = Object.assign(new SkillCandidateComparisonEntity(), {
        id: uuidv7(),
        candidateId: candidate.id,
        organizationId,
        revision,
        role: suite.role,
        suiteId: suite.suiteId,
        comparisonId: null,
        status: 'requested',
        verdicts: null,
        code: null,
        message: null,
        createdAt: new Date(),
      } satisfies SkillCandidateComparisonEntity);
      await this.comparisons.insert(
        row as Parameters<
          Repository<SkillCandidateComparisonEntity>['insert']
        >[0],
      );
      await this.events.send<KriterionEvents.EvaluationComparisonCreate>(
        'kriterion',
        {
          eventId: row.id,
          eventType: 'evaluation-comparison.create',
          aggregateId: candidate.id,
          aggregateVersion: revision,
          organizationId,
          projectId: settings.projectId,
          payload: {
            suiteId: suite.suiteId,
            agentId: candidate.agentId,
            baselineAgentVersionId: agent.latestVersionId!,
            candidateAgentVersionId: trial.id,
            serviceAccountId: settings.serviceAccountId,
            repetitions: settings.repetitions,
            ...(maxCostUsd ? { maxCostUsd } : {}),
            ...(heldOutTaskIds.length > 0 ? { heldOutTaskIds } : {}),
          },
        },
      );
    }
    return {
      trialAgentVersionId: trial.id,
      evaluation: {
        status: 'evaluating',
        reason: null,
        meetsBar: null,
        complete: false,
      },
    };
  }

  /** Ends a revision's trial (its decision, or the candidate's). */
  close(
    organizationId: string,
    trialAgentVersionId: string | null,
  ): Promise<void> {
    return trialAgentVersionId
      ? this.versions.closeTrialOf(organizationId, trialAgentVersionId)
      : Promise.resolve();
  }

  comparisonsOf(
    candidateId: string,
    revisions?: readonly number[],
  ): Promise<SkillCandidateComparisonEntity[]> {
    return this.comparisons.find({
      where: {
        candidateId,
        ...(revisions ? { revision: In([...revisions]) } : {}),
      },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  /** A comparison by its command's ID (Kriterion's `idempotencyKey`); null when it isn't Agora's. */
  async find(
    id: string | null | undefined,
  ): Promise<SkillCandidateComparisonEntity | null> {
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    return this.comparisons.findOneBy({ id });
  }

  async save(row: SkillCandidateComparisonEntity): Promise<void> {
    await this.comparisons.save(row);
  }
}
