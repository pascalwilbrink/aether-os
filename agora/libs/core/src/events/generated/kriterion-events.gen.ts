// This file is generated from kriterion.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `agent-version.regression-detected`.
 */
export interface AgentVersionRegressionDetected {
  regressionId: string;
  agentId: string;
  agentVersionId: string;
  previousAgentVersionId: string;
  measure: 'successRate' | 'firstRoundPassRate';
  version: {
    hits: number;
    count: number;
  };
  previous: {
    hits: number;
    count: number;
  };
  sameTemplates: boolean;
}

/**
 * Payload of `evaluation-comparison.cancelled`.
 */
export interface EvaluationComparisonCancelled {
  /**
   * The key it was started with (a command's `eventId`).
   */
  idempotencyKey?: string | null;
  comparisonId: string;
  agentId: string;
  baselineAgentVersionId: string;
  candidateAgentVersionId: string;
  reason: 'requested' | 'cost_limit';
  cancelledBy: string;
}

/**
 * Payload of `evaluation-comparison.completed`.
 */
export interface EvaluationComparisonCompleted {
  /**
   * The key it was started with (a command's `eventId`).
   */
  idempotencyKey?: string | null;
  comparisonId: string;
  suiteId: string;
  suiteVersionId: string;
  agentId: string;
  baselineAgentVersionId: string;
  candidateAgentVersionId: string;
  /**
   * Cases both sides ran.
   */
  cases: number;
  /**
   * The candidate against the baseline.
   */
  passRate: 'better' | 'worse' | 'no_clear_difference' | 'too_few';
  /**
   * The candidate against the baseline.
   */
  firstRoundPassRate: 'better' | 'worse' | 'no_clear_difference' | 'too_few';
  /**
   * The candidate against the baseline.
   */
  meanJudgeScore: 'better' | 'worse' | 'no_clear_difference' | 'too_few';
  /**
   * The candidate against the baseline.
   */
  meanRounds: 'better' | 'worse' | 'no_clear_difference' | 'too_few';
}

/**
 * Payload of `evaluation-comparison.create`.
 */
export interface EvaluationComparisonCreate {
  suiteId: string;
  /**
   * The suite version to run; its latest when left out.
   */
  suiteVersion?: number;
  agentId: string;
  baselineAgentVersionId: string;
  candidateAgentVersionId: string;
  serviceAccountId: string;
  repetitions?: number;
  /**
   * The cost limit for both sides together (US dollars, a decimal string).
   */
  maxCostUsd?: string;
  /**
   * Tasks whose cases aren't run (a candidate's evidence).
   *
   * @maxItems 100
   */
  heldOutTaskIds?: string[];
}

/**
 * Payload of `evaluation-comparison.create-rejected`.
 */
export interface EvaluationComparisonCreateRejected {
  idempotencyKey: string;
  suiteId: string;
  agentId: string;
  candidateAgentVersionId: string;
  /**
   * The code the HTTP API would answer with.
   */
  code: string;
  message: string;
}

/**
 * Payload of `evaluation-comparison.started`.
 */
export interface EvaluationComparisonStarted {
  /**
   * The key it was started with (a command's `eventId`).
   */
  idempotencyKey?: string | null;
  comparisonId: string;
  suiteId: string;
  suiteVersionId: string;
  agentId: string;
  baselineAgentVersionId: string;
  candidateAgentVersionId: string;
  baselineEvaluationId: string;
  candidateEvaluationId: string;
}

/**
 * Payload of `evaluation.cancelled`.
 */
export interface EvaluationCancelled {
  evaluationId: string;
  suiteId: string;
  suiteVersionId: string;
  agentId: string;
  agentVersionId: string;
  reason: 'requested' | 'cost_limit';
  cancelledBy: string;
  /**
   * Its cost at the last check (US dollars, a decimal string).
   */
  costUsd: string | null;
  maxCostUsd: string | null;
}

/**
 * Payload of `evaluation.completed`.
 */
export interface EvaluationCompleted {
  evaluationId: string;
  suiteId: string;
  suiteVersionId: string;
  agentId: string;
  agentVersionId: string;
  /**
   * The evaluation's `EvaluationSummary` (`kriterion.openapi.yaml`).
   */
  summary: {
    results: number;
    succeeded: number;
    failed: number;
    cancelled: number;
    rejected: number;
    awaitingReview: number;
    passRate: number | null;
    firstRoundPassRate: number | null;
    meanRounds: number | null;
    meanJudgeScore: number | null;
  };
}

/**
 * Payload of `evaluation.started`.
 */
export interface EvaluationStarted {
  evaluationId: string;
  suiteId: string;
  suiteVersionId: string;
  agentId: string;
  agentVersionId: string;
  /**
   * Cases times repetitions.
   */
  tasks: number;
}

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

/**
 * Payload of `skill-opportunity.detected`.
 */
export interface SkillOpportunityDetected {
  opportunityId: string;
  agentId: string;
  taskTemplateId: string;
  windowStart: string;
  outcomes: number;
  withoutSkill: number;
  projectId: string;
  /**
   * @minItems 1
   * @maxItems 10
   */
  taskIds: string[];
  /**
   * @maxItems 50
   */
  suiteTaskIds?: string[];
}

/**
 * Payload of `skill-version.struggling`.
 */
export interface SkillVersionStruggling {
  strugglingId: string;
  skillName: string;
  skillVersion: string;
  windowStart: string;
  firstRoundPassRate: {
    hits: number;
    count: number;
  };
  agentId: string;
  projectId: string;
  /**
   * @minItems 1
   * @maxItems 20
   */
  taskIds: string[];
}

/**
 * Payload of `suite-version.created`.
 */
export interface SuiteVersionCreated {
  suiteId: string;
  suiteVersionId: string;
  version: number;
  /**
   * How many cases it has.
   */
  cases: number;
}

/**
 * Payload of `suite.archived`.
 */
export interface SuiteArchived {
  suiteId: string;
}

/**
 * Payload of `suite.create-from-tasks`.
 */
export interface SuiteCreateFromTasks {
  name: string;
  description?: string;
  /**
   * @minItems 1
   * @maxItems 100
   */
  taskIds: string[];
  /**
   * Tasks never made a case (a candidate's evidence).
   *
   * @maxItems 100
   */
  exclude?: string[];
}

/**
 * Payload of `suite.create-from-tasks-rejected`.
 */
export interface SuiteCreateFromTasksRejected {
  idempotencyKey: string;
  code: string;
  message: string;
}

/**
 * Payload of `suite.created`.
 */
export interface SuiteCreated {
  suiteId: string;
  name: string;
  createdBy: string;
  createdAt: string;
}

/**
 * Payload of `suite.created-from-tasks`.
 */
export interface SuiteCreatedFromTasks {
  idempotencyKey: string;
  suiteId: string;
  suiteVersionId: string;
  version: number;
  /**
   * Tasks made a case.
   */
  used: number;
  /**
   * Tasks left out.
   */
  skipped: number;
}

/**
 * Payload of `suite.updated`.
 */
export interface SuiteUpdated {
  suiteId: string;
  name: string;
}

/** Every Kriterion event type, mapped to its payload. */
export interface KriterionEventPayloads {
  'agent-version.regression-detected': AgentVersionRegressionDetected;
  'evaluation-comparison.cancelled': EvaluationComparisonCancelled;
  'evaluation-comparison.completed': EvaluationComparisonCompleted;
  'evaluation-comparison.create-rejected': EvaluationComparisonCreateRejected;
  'evaluation-comparison.started': EvaluationComparisonStarted;
  'evaluation.cancelled': EvaluationCancelled;
  'evaluation.completed': EvaluationCompleted;
  'evaluation.started': EvaluationStarted;
  'evaluator-version.created': EvaluatorVersionCreated;
  'evaluator-version.deprecated': EvaluatorVersionDeprecated;
  'evaluator-version.published': EvaluatorVersionPublished;
  'evaluator.archived': EvaluatorArchived;
  'evaluator.created': EvaluatorCreated;
  'evaluator.updated': EvaluatorUpdated;
  'judgement.recorded': JudgementRecorded;
  'skill-opportunity.detected': SkillOpportunityDetected;
  'skill-version.struggling': SkillVersionStruggling;
  'suite-version.created': SuiteVersionCreated;
  'suite.archived': SuiteArchived;
  'suite.create-from-tasks-rejected': SuiteCreateFromTasksRejected;
  'suite.created': SuiteCreated;
  'suite.created-from-tasks': SuiteCreatedFromTasks;
  'suite.updated': SuiteUpdated;
}

export type KriterionEventType = keyof KriterionEventPayloads;

/** Every Kriterion event type in the spec. */
export const KRITERION_EVENT_TYPES = [
  'agent-version.regression-detected',
  'evaluation-comparison.cancelled',
  'evaluation-comparison.completed',
  'evaluation-comparison.create-rejected',
  'evaluation-comparison.started',
  'evaluation.cancelled',
  'evaluation.completed',
  'evaluation.started',
  'evaluator-version.created',
  'evaluator-version.deprecated',
  'evaluator-version.published',
  'evaluator.archived',
  'evaluator.created',
  'evaluator.updated',
  'judgement.recorded',
  'skill-opportunity.detected',
  'skill-version.struggling',
  'suite-version.created',
  'suite.archived',
  'suite.create-from-tasks-rejected',
  'suite.created',
  'suite.created-from-tasks',
  'suite.updated',
] as const satisfies readonly KriterionEventType[];

/** Every command Kriterion accepts, mapped to its payload. */
export interface KriterionCommandPayloads {
  'evaluation-comparison.create': EvaluationComparisonCreate;
  'suite.create-from-tasks': SuiteCreateFromTasks;
}

export type KriterionCommandType = keyof KriterionCommandPayloads;

/** Every command Kriterion accepts (on `kriterion.commands`). */
export const KRITERION_COMMAND_TYPES = [
  'evaluation-comparison.create',
  'suite.create-from-tasks',
] as const satisfies readonly KriterionCommandType[];
