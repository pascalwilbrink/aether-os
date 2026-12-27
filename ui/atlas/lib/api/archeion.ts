import "server-only";

import { config } from "../config";
import type { components } from "./generated/archeion-api";
import { all, ApiError, call, type Page } from "./http";

/**
 * Archeion's catalog of templates and starter kits, read for the Templates &
 * kits pages (written and published with its API, or `pnpm seed`), the
 * shared catalog every organization can use (`/v1/shared/…`, the platform's
 * own kits, `organizationId` null), and its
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

/** The shared catalog's starter kits (the platform's, every organization's to use). */
export const listSharedStarterKits = (token: string) =>
  paged<StarterKit>(token, "/v1/shared/starter-kits");

export const listSharedTemplates = (token: string) =>
  paged<Template>(token, "/v1/shared/templates");

/**
 * A kit the organization may use: its own, else the shared catalog's
 * (`organizationId` null), with its versions (a shared kit's are all
 * published or deprecated). A 404 when neither has it.
 */
export async function getUsableStarterKit(
  token: string,
  organizationId: string,
  starterKitId: string,
): Promise<{ kit: StarterKit; versions: StarterKitVersion[] }> {
  const id = encodeURIComponent(starterKitId);
  try {
    const kit = await getStarterKit(token, organizationId, starterKitId);
    return {
      kit,
      versions: await listStarterKitVersions(
        token,
        organizationId,
        starterKitId,
      ),
    };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
  const [kit, versions] = await Promise.all([
    call<StarterKit>(
      config.archeionUrl,
      `/v1/shared/starter-kits/${id}`,
      token,
    ),
    paged<StarterKitVersion>(token, `/v1/shared/starter-kits/${id}/versions`),
  ]);
  return { kit, versions };
}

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

/** A kit's latest published version, the organization's or a shared one. */
const latestVersionOf = (
  token: string,
  organizationId: string,
  kit: StarterKit,
) =>
  call<StarterKitVersion>(
    config.archeionUrl,
    kit.organizationId === null
      ? `/v1/shared/starter-kits/${encodeURIComponent(kit.id)}/versions/${encodeURIComponent(kit.latestVersion!.id)}`
      : `${organization(organizationId)}/starter-kits/${encodeURIComponent(kit.id)}/versions/${encodeURIComponent(kit.latestVersion!.id)}`,
    token,
  );

/**
 * The kits a project can start from: the organization's, then the shared
 * ones it doesn't replace by name, each at its latest published version,
 * and whether its setup task needs an agent made for it (it writes files
 * and names no agent of its own). What the onboarding's project step offers.
 */
export async function onboardingKits(
  token: string,
  organizationId: string,
): Promise<
  { kit: StarterKit; version: StarterKitVersion; needsSetupAgent: boolean }[]
> {
  const [own, shared] = await Promise.all([
    listStarterKits(token, organizationId),
    listSharedStarterKits(token),
  ]);
  const names = new Set(own.map((kit) => kit.name));
  const kits = [...own, ...shared.filter((kit) => !names.has(kit.name))].filter(
    (kit) => kit.latestVersion !== null && kit.status === "active",
  );
  const versions = await Promise.all(
    kits.map((kit) => latestVersionOf(token, organizationId, kit)),
  );
  return kits
    .map((kit, index) => ({ kit, version: versions[index] }))
    .map(({ kit, version }) => {
      const setup = version.manifest.spec.setup;
      return { kit, version, needsSetupAgent: Boolean(setup && !setup.agent) };
    });
}
