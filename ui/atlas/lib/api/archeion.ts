import "server-only";

import { config } from "../config";
import type { components } from "./generated/archeion-api";
import { all, call, type Page } from "./http";

/**
 * Archeion's catalog of templates and starter kits, read for the Templates &
 * kits pages (written and published with its API, or `pnpm seed`), and its
 * provisioning plans: what a kit would make, before Initium applies it.
 * Types generated from contracts/archeion.openapi.yaml (`pnpm generate:api`).
 */
type Schemas = components["schemas"];
export type Template = Schemas["TemplateResponse"];
export type StarterKit = Schemas["StarterKitResponse"];
export type StarterKitVersion = Schemas["StarterKitVersionResponse"];
export type ProvisioningPlan = Schemas["ProvisioningPlanResponse"];
export type PlanRequest = Schemas["CreateProvisioningPlanRequest"];

const organization = (organizationId: string) =>
  `/v1/organizations/${encodeURIComponent(organizationId)}`;

const paged = <T>(
  token: string,
  path: string,
  query: Record<string, string> = {},
) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100", ...query });
    if (cursor) search.set("cursor", cursor);
    return call<Page<T>>(config.archeionUrl, `${path}?${search}`, token);
  });

export const listTemplates = (token: string, organizationId: string) =>
  paged<Template>(token, `${organization(organizationId)}/templates`);

export const listStarterKits = (token: string, organizationId: string) =>
  paged<StarterKit>(token, `${organization(organizationId)}/starter-kits`);

export const getStarterKit = (
  token: string,
  organizationId: string,
  starterKitId: string,
) =>
  call<StarterKit>(
    config.archeionUrl,
    `${organization(organizationId)}/starter-kits/${encodeURIComponent(starterKitId)}`,
    token,
  );

/** A kit's versions, newest first; drafts and deprecated ones included. */
export const listStarterKitVersions = (
  token: string,
  organizationId: string,
  starterKitId: string,
) =>
  paged<StarterKitVersion>(
    token,
    `${organization(organizationId)}/starter-kits/${encodeURIComponent(starterKitId)}/versions`,
  );

/** Made once per Idempotency-Key: a form sent twice gives the same plan. */
export const createPlan = (
  token: string,
  organizationId: string,
  body: PlanRequest,
  idempotencyKey: string,
) =>
  call<ProvisioningPlan>(
    config.archeionUrl,
    `${organization(organizationId)}/provisioning-plans`,
    token,
    { method: "POST", body, headers: { "idempotency-key": idempotencyKey } },
  );

export const getPlan = (
  token: string,
  organizationId: string,
  planId: string,
) =>
  call<ProvisioningPlan>(
    config.archeionUrl,
    `${organization(organizationId)}/provisioning-plans/${encodeURIComponent(planId)}`,
    token,
  );
