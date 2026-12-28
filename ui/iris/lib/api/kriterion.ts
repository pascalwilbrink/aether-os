import "server-only";

import { config } from "../config";
import type {
  AgentOutcome,
  Evaluation,
  EvaluationComparison,
  EvaluationComparisonDetail,
  EvaluationResult,
  EvaluationUsage,
  Evaluator,
  EvaluatorVersion,
  KriterionSchema,
  Suite,
  SuiteVersion,
  OutcomeSummary,
  VersionComparison,
} from "./index";
import { call } from "./http";

type Page<T> = { items: T[]; nextCursor: string | null };

const kriterion = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.kriterionUrl, path, token, init);

const evaluatorsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/evaluators`;
const suitesOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/suites`;
const evaluationsOf = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/evaluations`;

// --- Evaluators ---

export const listEvaluators = (token: string, organizationId: string) =>
  kriterion<Page<Evaluator>>(
    `${evaluatorsOf(organizationId)}?limit=100`,
    token,
  );

export const getEvaluator = (
  token: string,
  organizationId: string,
  evaluatorId: string,
) =>
  kriterion<Evaluator>(`${evaluatorsOf(organizationId)}/${evaluatorId}`, token);

export const createEvaluator = (
  token: string,
  organizationId: string,
  body: KriterionSchema<"CreateEvaluatorRequest">,
) =>
  kriterion<Evaluator>(evaluatorsOf(organizationId), token, {
    method: "POST",
    body,
  });

export const archiveEvaluator = (
  token: string,
  organizationId: string,
  evaluatorId: string,
) =>
  kriterion<Evaluator>(
    `${evaluatorsOf(organizationId)}/${evaluatorId}/archive`,
    token,
    { method: "POST" },
  );

export const listEvaluatorVersions = (
  token: string,
  organizationId: string,
  evaluatorId: string,
) =>
  kriterion<Page<EvaluatorVersion>>(
    `${evaluatorsOf(organizationId)}/${evaluatorId}/versions?limit=100`,
    token,
  );

export const createEvaluatorVersion = (
  token: string,
  organizationId: string,
  evaluatorId: string,
  body: KriterionSchema<"EvaluatorVersionRequest">,
) =>
  kriterion<EvaluatorVersion>(
    `${evaluatorsOf(organizationId)}/${evaluatorId}/versions`,
    token,
    { method: "POST", body },
  );

const evaluatorVersionAction =
  (action: "publish" | "deprecate") =>
  (
    token: string,
    organizationId: string,
    evaluatorId: string,
    versionId: string,
  ) =>
    kriterion<EvaluatorVersion>(
      `${evaluatorsOf(organizationId)}/${evaluatorId}/versions/${versionId}/${action}`,
      token,
      { method: "POST" },
    );

export const publishEvaluatorVersion = evaluatorVersionAction("publish");
export const deprecateEvaluatorVersion = evaluatorVersionAction("deprecate");

// --- Suites ---

export const listSuites = (token: string, organizationId: string) =>
  kriterion<Page<Suite>>(`${suitesOf(organizationId)}?limit=100`, token);

export const getSuite = (
  token: string,
  organizationId: string,
  suiteId: string,
) => kriterion<Suite>(`${suitesOf(organizationId)}/${suiteId}`, token);

export const createSuite = (
  token: string,
  organizationId: string,
  body: KriterionSchema<"CreateSuiteRequest">,
) =>
  kriterion<Suite>(suitesOf(organizationId), token, { method: "POST", body });

export const archiveSuite = (
  token: string,
  organizationId: string,
  suiteId: string,
) =>
  kriterion<Suite>(`${suitesOf(organizationId)}/${suiteId}/archive`, token, {
    method: "POST",
  });

export const listSuiteVersions = (
  token: string,
  organizationId: string,
  suiteId: string,
) =>
  kriterion<Page<SuiteVersion>>(
    `${suitesOf(organizationId)}/${suiteId}/versions?limit=100`,
    token,
  );

export const createSuiteVersion = (
  token: string,
  organizationId: string,
  suiteId: string,
  body: KriterionSchema<"SuiteVersionRequest">,
) =>
  kriterion<SuiteVersion>(
    `${suitesOf(organizationId)}/${suiteId}/versions`,
    token,
    {
      method: "POST",
      body,
    },
  );

/** A new version of tasks' briefs (Kriterion reads them from Hephaestus). */
export const createSuiteVersionFromTasks = (
  token: string,
  organizationId: string,
  suiteId: string,
  body: KriterionSchema<"SuiteVersionFromTasksRequest">,
) =>
  kriterion<KriterionSchema<"SuiteVersionFromTasksResponse">>(
    `${suitesOf(organizationId)}/${suiteId}/versions/from-tasks`,
    token,
    { method: "POST", body },
  );

// --- Evaluations ---

export function listEvaluations(
  token: string,
  organizationId: string,
  projectId: string,
  filter: { suiteId?: string; agentId?: string } = {},
) {
  const query = new URLSearchParams({ limit: "50" });
  if (filter.suiteId) query.set("suiteId", filter.suiteId);
  if (filter.agentId) query.set("agentId", filter.agentId);
  return kriterion<Page<Evaluation>>(
    `${evaluationsOf(organizationId, projectId)}?${query}`,
    token,
  );
}

export const getEvaluation = (
  token: string,
  organizationId: string,
  projectId: string,
  evaluationId: string,
) =>
  kriterion<Evaluation>(
    `${evaluationsOf(organizationId, projectId)}/${evaluationId}`,
    token,
  );

/** Starts one (`Idempotency-Key`: a resubmitted form never starts two). */
export const createEvaluation = (
  token: string,
  organizationId: string,
  projectId: string,
  body: KriterionSchema<"EvaluationRequest">,
  idempotencyKey: string,
) =>
  kriterion<Evaluation>(evaluationsOf(organizationId, projectId), token, {
    method: "POST",
    body,
    headers: { "idempotency-key": idempotencyKey },
  });

export const cancelEvaluation = (
  token: string,
  organizationId: string,
  projectId: string,
  evaluationId: string,
) =>
  kriterion<Evaluation>(
    `${evaluationsOf(organizationId, projectId)}/${evaluationId}/cancel`,
    token,
    { method: "POST" },
  );

/** What its tasks' model calls cost now (Kriterion asks Pylon). */
export const getEvaluationUsage = (
  token: string,
  organizationId: string,
  projectId: string,
  evaluationId: string,
) =>
  kriterion<EvaluationUsage>(
    `${evaluationsOf(organizationId, projectId)}/${evaluationId}/usage`,
    token,
  );

/** Every result, one per case and repetition, in the suite's order (up to 500: 100 cases × 5). */
export async function listEvaluationResults(
  token: string,
  organizationId: string,
  projectId: string,
  evaluationId: string,
): Promise<EvaluationResult[]> {
  const results: EvaluationResult[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const page: Page<EvaluationResult> = await kriterion<
      Page<EvaluationResult>
    >(
      `${evaluationsOf(organizationId, projectId)}/${evaluationId}/results?${query}`,
      token,
    );
    results.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && results.length < 1000);
  return results;
}

// --- Evaluation comparisons (../docs/skill-evolution.md) ---

const comparisonsOf = (organizationId: string, projectId: string) =>
  `/v1/organizations/${organizationId}/projects/${projectId}/evaluation-comparisons`;

export const listEvaluationComparisons = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  kriterion<Page<EvaluationComparison>>(
    `${comparisonsOf(organizationId, projectId)}?limit=50`,
    token,
  );

/** The comparison with both evaluations and its cases side by side. */
export const getEvaluationComparison = (
  token: string,
  organizationId: string,
  projectId: string,
  comparisonId: string,
) =>
  kriterion<EvaluationComparisonDetail>(
    `${comparisonsOf(organizationId, projectId)}/${comparisonId}`,
    token,
  );

/** Starts one (`Idempotency-Key`: a resubmitted form never starts two). */
export const createEvaluationComparison = (
  token: string,
  organizationId: string,
  projectId: string,
  body: KriterionSchema<"EvaluationComparisonRequest">,
  idempotencyKey: string,
) =>
  kriterion<EvaluationComparison>(
    comparisonsOf(organizationId, projectId),
    token,
    {
      method: "POST",
      body,
      headers: { "idempotency-key": idempotencyKey },
    },
  );

export const cancelEvaluationComparison = (
  token: string,
  organizationId: string,
  projectId: string,
  comparisonId: string,
) =>
  kriterion<EvaluationComparison>(
    `${comparisonsOf(organizationId, projectId)}/${comparisonId}/cancel`,
    token,
    { method: "POST" },
  );

// --- Agent outcomes (../docs/outcomes.md) ---

export type OutcomeGrouping = KriterionSchema<"OutcomeGrouping">;

/** Measures per group (`org:insights:read`, or `task:read` in `projectId`). */
export function summarizeAgentOutcomes(
  token: string,
  organizationId: string,
  filter: {
    groupBy?: OutcomeGrouping;
    agentId?: string;
    agentVersionId?: string;
    projectId?: string;
    /** Only outcomes reading this skill, and its agent versions' outcomes without it. */
    skill?: string;
    from?: string;
    to?: string;
  },
) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filter)) {
    if (value) query.set(name, value);
  }
  return kriterion<OutcomeSummary>(
    `/v1/organizations/${organizationId}/agent-outcomes/summary?${query}`,
    token,
  );
}

/** A version of the agent against another (by default the latest two with outcomes). */
export function compareAgentVersions(
  token: string,
  organizationId: string,
  agentId: string,
  filter: {
    versionId?: string;
    againstVersionId?: string;
    projectId?: string;
  } = {},
) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filter)) {
    if (value) query.set(name, value);
  }
  return kriterion<VersionComparison>(
    `/v1/organizations/${organizationId}/agents/${agentId}/version-comparison?${query}`,
    token,
  );
}

/** A project's outcomes, the latest finished first. */
export function listAgentOutcomes(
  token: string,
  organizationId: string,
  projectId: string,
  filter: { agentId?: string; agentVersionId?: string; status?: string } = {},
) {
  const query = new URLSearchParams({ limit: "50" });
  for (const [name, value] of Object.entries(filter)) {
    if (value) query.set(name, value);
  }
  return kriterion<Page<AgentOutcome>>(
    `/v1/organizations/${organizationId}/projects/${projectId}/agent-outcomes?${query}`,
    token,
  );
}
