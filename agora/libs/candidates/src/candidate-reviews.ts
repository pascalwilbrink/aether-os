import { Injectable } from '@nestjs/common';

import { AgentVersionsService } from '@agora/agents';
import { AccessControl, Transactional, type ApiTypes } from '@agora/core';
import { SkillsService } from '@agora/skills';

import { CandidateTrials } from './candidate-trials.js';
import { SkillExtractionsService } from './skill-extractions.service.js';
import {
  SkillCandidateRevisionsExhaustedError,
  SkillCandidateTransitionError,
  SkillCandidateUnevaluatedError,
} from './candidates.errors.js';
import { SkillCandidatesService } from './skill-candidates.service.js';
import type { SkillCandidateEntity } from './skill-candidate.entity.js';

/** Where a reviewer may decide: evaluated, above or below the bar. */
const DECIDABLE: readonly ApiTypes.SkillCandidateStatus[] = [
  'ready',
  'below_bar',
];

/**
 * People's decisions on candidates (../../../../docs/skill-evolution.md,
 * Review): approve (`agent:publish`; a `ready` candidate becomes a skill
 * version, with its provenance, and drafts of the agents that should take
 * it), reject, request changes (both from `ready` or `below_bar`) and
 * withdraw (`agent:write`). Every decision closes the revision's trial.
 */
@Injectable()
export class CandidateReviews {
  constructor(
    private readonly candidates: SkillCandidatesService,
    private readonly trials: CandidateTrials,
    private readonly skills: SkillsService,
    private readonly versions: AgentVersionsService,
    private readonly access: AccessControl,
    private readonly extractions: SkillExtractionsService,
  ) {}

  @Transactional()
  async approve(
    organizationId: string,
    candidateId: string,
    dto: ApiTypes.ApproveSkillCandidateRequest,
  ): Promise<ApiTypes.SkillCandidateResponse> {
    const candidate = await this.candidates.lock(organizationId, candidateId);
    if (candidate.status !== 'ready') {
      throw new SkillCandidateTransitionError(
        candidateId,
        candidate.status,
        'approved',
      );
    }
    const revision = await this.candidates.latest(candidate, true);
    const acknowledged = dto.acknowledgeUnevaluated ?? false;
    if (!revision.evaluation.complete && !acknowledged) {
      throw new SkillCandidateUnevaluatedError(candidateId);
    }
    const by = this.access.principal().sub;
    const now = new Date();
    const { bar } = await this.trials.settingsOf(organizationId);
    const provenance: ApiTypes.ExtractedProvenance = {
      kind: 'extracted',
      candidateId,
      revision: revision.revision,
      proposedBy: revision.proposedBy,
      extractionTaskIds: revision.source.taskId ? [revision.source.taskId] : [],
      evidenceTaskIds: [],
      bar,
      evaluation: (await this.candidates.respond(candidate)).revision
        .evaluation,
      acknowledgeUnevaluated: acknowledged,
      approvedBy: by,
      approvedAt: now.toISOString(),
    };

    const files = revision.files ?? [];
    let skillId: string;
    let version: number;
    if (candidate.skillId) {
      const published = await this.skills.createVersion(
        organizationId,
        candidate.skillId,
        { files },
        provenance,
      );
      skillId = published.skillId;
      version = published.version;
    } else {
      const created = await this.skills.create(
        organizationId,
        { name: candidate.name, files },
        provenance,
      );
      skillId = created.id;
      version = created.latestVersion;
      // A new skill from an opportunity keeps the suite it was judged on.
      const targetSuiteId = await this.extractions.targetSuiteOf(
        organizationId,
        candidate.id,
        null,
      );
      if (targetSuiteId) {
        await this.skills.setEvaluation(organizationId, skillId, {
          suiteId: targetSuiteId,
        });
      }
    }
    await this.trials.close(organizationId, revision.trialAgentVersionId);

    // Drafts for people to publish: the target agent's, then every other
    // agent whose published version pinned the version it improves.
    const pin = {
      name: candidate.name,
      version: String(version),
      enabled: true,
    };
    const withPin = (skills: ApiTypes.AgentSkillConfiguration[]) =>
      skills.some((skill) => skill.name === candidate.name)
        ? skills.map((skill) =>
            skill.name === candidate.name
              ? { ...pin, enabled: skill.enabled }
              : skill,
          )
        : [...skills, pin];
    const drafted = [
      (
        await this.versions.createDerived(
          organizationId,
          candidate.agentId,
          withPin,
        )
      ).id,
    ];
    if (candidate.skillId && candidate.baseVersion) {
      const others = await this.versions.publishedPinning(
        organizationId,
        candidate.name,
        candidate.baseVersion,
      );
      for (const other of others) {
        if (other.agentId === candidate.agentId) continue;
        drafted.push(
          (
            await this.versions.createDerived(
              organizationId,
              other.agentId,
              withPin,
            )
          ).id,
        );
      }
    }

    revision.review = {
      decision: 'approved',
      comment: dto.comment ?? null,
      comments: [],
      acknowledgeUnevaluated: acknowledged,
      decidedBy: by,
      decidedAt: now.toISOString(),
    };
    await this.candidates.saveRevision(revision);
    candidate.status = 'approved';
    candidate.skillId = skillId;
    candidate.skillVersion = version;
    candidate.draftedAgentVersionIds = drafted;
    const skillVersion = await this.skills.getVersion(
      organizationId,
      skillId,
      version,
    );
    await this.candidates.emitFor(candidate, 'skill-candidate.approved', {
      candidateId,
      revision: revision.revision,
      skillId,
      skillVersionId: skillVersion.id,
      skillVersion: version,
      agentVersionIds: drafted,
      acknowledgeUnevaluated: acknowledged,
      approvedBy: by,
    });
    await this.candidates.save(candidate);
    return this.candidates.respond(candidate);
  }

  @Transactional()
  async reject(
    organizationId: string,
    candidateId: string,
    dto: ApiTypes.RejectSkillCandidateRequest,
  ): Promise<ApiTypes.SkillCandidateResponse> {
    return this.decide(organizationId, candidateId, 'rejected', {
      comment: dto.comment ?? null,
      comments: [],
    });
  }

  @Transactional()
  async requestChanges(
    organizationId: string,
    candidateId: string,
    dto: ApiTypes.RequestSkillCandidateChangesRequest,
  ): Promise<ApiTypes.SkillCandidateResponse> {
    return this.decide(organizationId, candidateId, 'changes_requested', {
      comment: null,
      comments: dto.comments,
    });
  }

  /**
   * Anything not decided yet; withdrawing a withdrawn candidate changes
   * nothing. `by` for a curator's task that failed (no request).
   */
  @Transactional()
  async withdraw(
    organizationId: string,
    candidateId: string,
    by: string = this.access.principal().sub,
  ): Promise<ApiTypes.SkillCandidateResponse> {
    const candidate = await this.candidates.lock(organizationId, candidateId);
    if (candidate.status === 'withdrawn') {
      return this.candidates.respond(candidate);
    }
    if (candidate.status === 'approved' || candidate.status === 'rejected') {
      throw new SkillCandidateTransitionError(
        candidateId,
        candidate.status,
        'withdrawn',
      );
    }
    const revision = await this.candidates.latest(candidate);
    await this.trials.close(organizationId, revision.trialAgentVersionId);
    candidate.status = 'withdrawn';
    await this.emitDecided(
      candidate,
      'skill-candidate.withdrawn',
      revision.revision,
      by,
    );
    await this.candidates.save(candidate);
    return this.candidates.respond(candidate);
  }

  private async decide(
    organizationId: string,
    candidateId: string,
    decision: 'rejected' | 'changes_requested',
    review: Pick<ApiTypes.SkillCandidateReview, 'comment' | 'comments'>,
  ): Promise<ApiTypes.SkillCandidateResponse> {
    const candidate = await this.candidates.lock(organizationId, candidateId);
    if (!DECIDABLE.includes(candidate.status)) {
      throw new SkillCandidateTransitionError(
        candidateId,
        candidate.status,
        decision === 'rejected' ? 'rejected' : 'sent back',
      );
    }
    if (decision === 'changes_requested') {
      const { maxRevisions } = await this.trials.settingsOf(organizationId);
      if (candidate.latestRevision >= maxRevisions) {
        throw new SkillCandidateRevisionsExhaustedError(
          candidateId,
          maxRevisions,
        );
      }
    }
    const revision = await this.candidates.latest(candidate);
    await this.trials.close(organizationId, revision.trialAgentVersionId);
    revision.review = {
      decision,
      ...review,
      acknowledgeUnevaluated: false,
      decidedBy: this.access.principal().sub,
      decidedAt: new Date().toISOString(),
    };
    await this.candidates.saveRevision(revision);
    candidate.status = decision;
    if (decision === 'changes_requested' && revision.source.kind === 'task') {
      // A curator's candidate: the curator revises it.
      await this.extractions.startRevision(
        candidate,
        await this.candidates.latest(candidate, true),
        review.comments,
      );
    }
    await this.emitDecided(
      candidate,
      decision === 'rejected'
        ? 'skill-candidate.rejected'
        : 'skill-candidate.changes-requested',
      revision.revision,
    );
    await this.candidates.save(candidate);
    return this.candidates.respond(candidate);
  }

  private emitDecided(
    candidate: SkillCandidateEntity,
    eventType:
      | 'skill-candidate.rejected'
      | 'skill-candidate.changes-requested'
      | 'skill-candidate.withdrawn',
    revision: number,
    by: string = this.access.principal().sub,
  ): Promise<void> {
    return this.candidates.emitFor(candidate, eventType, {
      candidateId: candidate.id,
      revision,
      by,
    });
  }
}
