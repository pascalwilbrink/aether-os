// This file is generated from kriterion.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `evaluator-version.created`.
 */
export interface EvaluatorVersionCreated {
  evaluatorId: string;
  evaluatorVersionId: string;
  version: number;
}

/**
 * Payload of `evaluator-version.deprecated`.
 */
export interface EvaluatorVersionDeprecated {
  evaluatorId: string;
  evaluatorVersionId: string;
}

/**
 * Payload of `evaluator-version.published`.
 */
export interface EvaluatorVersionPublished {
  evaluatorId: string;
  evaluatorVersionId: string;
  version: number;
  /**
   * The version this one replaced (deprecated), if any.
   */
  previousVersionId: string | null;
}

/**
 * Payload of `evaluator.archived`.
 */
export interface EvaluatorArchived {
  evaluatorId: string;
}

/**
 * Payload of `evaluator.created`.
 */
export interface EvaluatorCreated {
  evaluatorId: string;
  name: string;
  createdBy: string;
  createdAt: string;
}

/**
 * Payload of `evaluator.updated`.
 */
export interface EvaluatorUpdated {
  evaluatorId: string;
  name: string;
}

/**
 * Payload of `judgement.recorded`.
 */
export interface JudgementRecorded {
  judgementId: string;
  taskId: string;
  executionId: string;
  round: number;
  criterionKey: string;
  evaluatorId: string;
  evaluatorVersionId: string;
  threshold: number;
  score: number;
  passed: boolean;
}

/** Every Kriterion event type, mapped to its payload. */
export interface KriterionEventPayloads {
  'evaluator-version.created': EvaluatorVersionCreated;
  'evaluator-version.deprecated': EvaluatorVersionDeprecated;
  'evaluator-version.published': EvaluatorVersionPublished;
  'evaluator.archived': EvaluatorArchived;
  'evaluator.created': EvaluatorCreated;
  'evaluator.updated': EvaluatorUpdated;
  'judgement.recorded': JudgementRecorded;
}

export type KriterionEventType = keyof KriterionEventPayloads;

/** Every Kriterion event type in the spec. */
export const KRITERION_EVENT_TYPES = [
  'evaluator-version.created',
  'evaluator-version.deprecated',
  'evaluator-version.published',
  'evaluator.archived',
  'evaluator.created',
  'evaluator.updated',
  'judgement.recorded',
] as const satisfies readonly KriterionEventType[];
