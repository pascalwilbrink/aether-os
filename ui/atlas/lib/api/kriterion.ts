import "server-only";

import { config } from "../config";
import type { components } from "./generated/kriterion-api";
import { all, call, type Page } from "./http";

/**
 * Kriterion's evaluators, suites and evaluations, read for the Evaluations
 * page (written and started in Iris). Types generated from
 * contracts/kriterion.openapi.yaml (`pnpm generate:api`).
 */
type Schemas = components["schemas"];
export type Evaluator = Schemas["EvaluatorResponse"];
export type EvaluatorVersion = Schemas["EvaluatorVersionResponse"];
export type Suite = Schemas["SuiteResponse"];
export type SuiteVersion = Schemas["SuiteVersionResponse"];
export type Evaluation = Schemas["EvaluationResponse"];

const organization = (organizationId: string) =>
  `/v1/organizations/${organizationId}`;

const paged = <T>(token: string, path: string) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100" });
    if (cursor) search.set("cursor", cursor);
    return call<Page<T>>(config.kriterionUrl, `${path}?${search}`, token);
  });

export const listEvaluators = (token: string, organizationId: string) =>
  paged<Evaluator>(token, `${organization(organizationId)}/evaluators`);

export const listEvaluatorVersions = (
  token: string,
  organizationId: string,
  evaluatorId: string,
) =>
  paged<EvaluatorVersion>(
    token,
    `${organization(organizationId)}/evaluators/${evaluatorId}/versions`,
  );

export const listSuites = (token: string, organizationId: string) =>
  paged<Suite>(token, `${organization(organizationId)}/suites`);

/** One version of a suite, by its number. */
export const getSuiteVersion = (
  token: string,
  organizationId: string,
  suiteId: string,
  version: number,
) =>
  call<SuiteVersion>(
    config.kriterionUrl,
    `${organization(organizationId)}/suites/${suiteId}/versions/${version}`,
    token,
  );

/** A project's latest evaluations, newest first (its first page: 50). */
export const listEvaluations = (
  token: string,
  organizationId: string,
  projectId: string,
) =>
  call<Page<Evaluation>>(
    config.kriterionUrl,
    `${organization(organizationId)}/projects/${projectId}/evaluations?limit=50`,
    token,
  ).then((page) => page.items);

// --- Agent outcomes (docs/outcomes.md) ---

export type OutcomeSummary = Schemas["OutcomeSummaryResponse"];
export type VersionComparison = Schemas["VersionComparisonResponse"];

/** An agent's measures per week since `from` (`org:insights:read`). */
export const weeklyOutcomes = (
  token: string,
  organizationId: string,
  agentId: string,
  from: string,
) =>
  call<OutcomeSummary>(
    config.kriterionUrl,
    `${organization(organizationId)}/agent-outcomes/summary?${new URLSearchParams({ groupBy: "week", agentId, from })}`,
    token,
  );

/** The agent's latest version with outcomes against the one before. */
export const compareAgentVersions = (
  token: string,
  organizationId: string,
  agentId: string,
) =>
  call<VersionComparison>(
    config.kriterionUrl,
    `${organization(organizationId)}/agents/${agentId}/version-comparison`,
    token,
  );
