import { DomainError } from '@agora/core';

/** A proposal or revision Agora can't take (an agent without a published version, both a skill and a name). */
export class SkillCandidateInvalidError extends DomainError {
  constructor(reason: string) {
    super(reason, 'SKILL_CANDIDATE_INVALID');
  }
}

export class SkillCandidateTransitionError extends DomainError {
  constructor(candidateId: string, status: string, action: string) {
    super(
      `Skill candidate ${candidateId} is ${status}: it can't be ${action}.`,
      'SKILL_CANDIDATE_INVALID_TRANSITION',
    );
  }
}

/** Approving a candidate whose comparisons didn't all complete needs `acknowledgeUnevaluated`. */
export class SkillCandidateUnevaluatedError extends DomainError {
  constructor(candidateId: string) {
    super(
      `Skill candidate ${candidateId} wasn't fully evaluated: approve it with acknowledgeUnevaluated.`,
      'SKILL_CANDIDATE_UNEVALUATED',
    );
  }
}

export class SkillCandidateRevisionsExhaustedError extends DomainError {
  constructor(candidateId: string, maxRevisions: number) {
    super(
      `Skill candidate ${candidateId} has had its ${maxRevisions} revisions: approve or reject it.`,
      'SKILL_CANDIDATE_REVISIONS_EXHAUSTED',
    );
  }
}

export class SkillEvolutionNotConfiguredError extends DomainError {
  constructor(reason: string) {
    super(reason, 'SKILL_EVOLUTION_NOT_CONFIGURED');
  }
}

export class SkillExtractionInvalidError extends DomainError {
  constructor(reason: string) {
    super(reason, 'SKILL_EXTRACTION_INVALID');
  }
}
