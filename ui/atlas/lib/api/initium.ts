import "server-only";

import { config } from "../config";
import type { components } from "./generated/initium-api";
import { call, type Page } from "./http";

/**
 * Initium, the onboarding service: it creates an organization and sets it
 * up in Polis and Pylon with the person's own token. Types generated from
 * contracts/initium.openapi.yaml (`pnpm generate:api`).
 */
type Schemas = components["schemas"];
export type Onboarding = Schemas["OnboardingResponse"];
export type SkippableStep = Schemas["SkippableStep"];
export type OrganizationRequest = Schemas["OrganizationStepRequest"];
export type StructureRequest = Schemas["StructureStepRequest"];
export type ProjectRequest = Schemas["ProjectStepRequest"];
export type ModelKeyRequest = Schemas["ModelKeyStepRequest"];
export type GitHubRequest = Schemas["GitHubStepRequest"];
export type InvitationsRequest = Schemas["InvitationsStepRequest"];

const post = (token: string, path: string, body?: unknown) =>
  call<Onboarding>(config.initiumUrl, `/v1/onboardings${path}`, token, {
    method: "POST",
    body,
  });

/** The person's onboarding in progress (one at a time), or null. */
export const currentOnboarding = (token: string) =>
  call<Page<Onboarding>>(
    config.initiumUrl,
    "/v1/onboardings?status=in_progress&limit=1",
    token,
  ).then((page) => page.items[0] ?? null);

/** Starts one, or returns the one in progress. */
export const startOnboarding = (token: string) => post(token, "");

export const createOrganization = (
  token: string,
  id: string,
  body: OrganizationRequest,
) => post(token, `/${encodeURIComponent(id)}/organization`, body);

export const createStructure = (
  token: string,
  id: string,
  body: StructureRequest,
) => post(token, `/${encodeURIComponent(id)}/structure`, body);

export const createProject = (
  token: string,
  id: string,
  body: ProjectRequest,
) => post(token, `/${encodeURIComponent(id)}/project`, body);

/** Passed on to Pylon; Initium never keeps the key. */
export const setModelKey = (token: string, id: string, body: ModelKeyRequest) =>
  post(token, `/${encodeURIComponent(id)}/model-key`, body);

/** The GitHub installation the project's repository goes in (Proxenos's). */
export const chooseGitHub = (token: string, id: string, body: GitHubRequest) =>
  post(token, `/${encodeURIComponent(id)}/github`, body);

export const inviteColleagues = (
  token: string,
  id: string,
  body: InvitationsRequest,
) => post(token, `/${encodeURIComponent(id)}/invitations`, body);

export const skipStep = (token: string, id: string, step: SkippableStep) =>
  post(
    token,
    `/${encodeURIComponent(id)}/steps/${encodeURIComponent(step)}/skip`,
  );

export const completeOnboarding = (token: string, id: string) =>
  post(token, `/${encodeURIComponent(id)}/complete`);

// ---------- plan applications ----------

export type PlanApplication = Schemas["PlanApplicationResponse"];
export type ApplyPlanRequest = Schemas["ApplyPlanRequest"];

const applications = (organizationId: string) =>
  `/v1/organizations/${encodeURIComponent(organizationId)}/plan-applications`;

/** Applies an Archeion plan with the person's token; a plan applied already returns its application. */
export const applyPlan = (
  token: string,
  organizationId: string,
  body: ApplyPlanRequest,
) =>
  call<PlanApplication>(
    config.initiumUrl,
    applications(organizationId),
    token,
    {
      method: "POST",
      body,
    },
  );

export const getPlanApplication = (
  token: string,
  organizationId: string,
  id: string,
) =>
  call<PlanApplication>(
    config.initiumUrl,
    `${applications(organizationId)}/${encodeURIComponent(id)}`,
    token,
  );

/** The person's application of a plan, if they applied it. */
export const applicationOfPlan = (
  token: string,
  organizationId: string,
  planId: string,
) =>
  call<Page<PlanApplication>>(
    config.initiumUrl,
    `${applications(organizationId)}?planId=${encodeURIComponent(planId)}&limit=1`,
    token,
  ).then((page) => page.items[0] ?? null);

export const resumePlanApplication = (
  token: string,
  organizationId: string,
  id: string,
) =>
  call<PlanApplication>(
    config.initiumUrl,
    `${applications(organizationId)}/${encodeURIComponent(id)}/resume`,
    token,
    { method: "POST" },
  );
