import { Injectable } from '@nestjs/common';

import type { ApiTypes } from '@agora/core';

import type { SkillCandidateComparisonEntity } from './skill-candidate-comparison.entity.js';
import type { SkillCandidateRevisionEntity } from './skill-candidate-revision.entity.js';
import type { SkillCandidateEntity } from './skill-candidate.entity.js';

@Injectable()
export class CandidateMapper {
  toResponse(
    candidate: SkillCandidateEntity,
    revision: SkillCandidateRevisionEntity,
    comparisons: readonly SkillCandidateComparisonEntity[],
    withFiles: boolean,
  ): ApiTypes.SkillCandidateResponse {
    return {
      id: candidate.id,
      organizationId: candidate.organizationId,
      skillId: candidate.skillId,
      name: candidate.name,
      baseVersion: candidate.baseVersion,
      agentId: candidate.agentId,
      status: candidate.status,
      latestRevision: candidate.latestRevision,
      revision: this.toRevision(revision, comparisons, withFiles),
      skillVersion: candidate.skillVersion,
      draftedAgentVersionIds: candidate.draftedAgentVersionIds,
      version: candidate.version,
      createdBy: candidate.createdBy,
      createdAt: candidate.createdAt.toISOString(),
      updatedAt: candidate.updatedAt.toISOString(),
    };
  }

  toRevision(
    revision: SkillCandidateRevisionEntity,
    comparisons: readonly SkillCandidateComparisonEntity[],
    withFiles: boolean,
  ): ApiTypes.SkillCandidateRevision {
    return {
      id: revision.id,
      candidateId: revision.candidateId,
      revision: revision.revision,
      description: revision.description,
      rationale: revision.rationale,
      fileCount: revision.fileCount,
      sizeBytes: revision.sizeBytes,
      ...(withFiles && revision.files ? { files: revision.files } : {}),
      checks: revision.checks,
      trialAgentVersionId: revision.trialAgentVersionId,
      evaluation: this.toEvaluation(revision, comparisons),
      review: revision.review,
      source: revision.source,
      proposedBy: revision.proposedBy,
      createdAt: revision.createdAt.toISOString(),
    };
  }

  toEvaluation(
    revision: SkillCandidateRevisionEntity,
    comparisons: readonly SkillCandidateComparisonEntity[],
  ): ApiTypes.SkillCandidateEvaluation {
    return {
      ...revision.evaluation,
      comparisons: comparisons
        .filter((comparison) => comparison.revision === revision.revision)
        .map((comparison) => ({
          role: comparison.role,
          suiteId: comparison.suiteId,
          comparisonId: comparison.comparisonId,
          status: comparison.status,
          verdicts: comparison.verdicts,
          code: comparison.code,
          message: comparison.message,
        })),
    };
  }
}
