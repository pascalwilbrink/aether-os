import "server-only";

import { config } from "../config";
import type { components } from "./generated/archeion-api";
import { all, ApiError, call, type Page } from "./http";

/**
 * Archeion's catalog of templates and starter kits, for the Templates &
 * kits pages (packages imported, their versions published and deprecated,
 * and downloaded), the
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
export type TemplateVersion = Schemas["TemplateVersionResponse"];
export type PackageValidation = Schemas["ValidationResponse"];
export type PackageFiles = Schemas["PackageRequest"]["files"];
export type PackageDownload = Schemas["PackageDownload"];
export type CatalogShare = Schemas["CatalogShareResponse"];
export type CatalogShareStatus = Schemas["CatalogShareStatus"];

/** The two kinds of catalog item, as their paths name them. */
export type CatalogKind = "templates" | "starter-kits";
export type CatalogItem = Template | StarterKit;
export type CatalogVersion = TemplateVersion | StarterKitVersion;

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

const itemPath = (organizationId: string, kind: CatalogKind, itemId: string) =>
  `${organization(organizationId)}/${kind}/${encodeURIComponent(itemId)}`;

export const getTemplate = (
  token: string,
  organizationId: string,
  templateId: string,
) =>
  call<Template>(
    config.archeionUrl,
    itemPath(organizationId, "templates", templateId),
    token,
  );

/** A template's versions, newest first; drafts and deprecated ones included. */
export const listTemplateVersions = (
  token: string,
  organizationId: string,
  templateId: string,
) =>
  paged<TemplateVersion>(
    token,
    `${itemPath(organizationId, "templates", templateId)}/versions`,
  );

/** A package checked, nothing kept (`org:template:write`). */
export const validatePackage = (
  token: string,
  organizationId: string,
  files: PackageFiles,
) =>
  call<PackageValidation>(
    config.archeionUrl,
    `${organization(organizationId)}/validations`,
    token,
    { method: "POST", body: { files } },
  );

/** The organization's item with that name, archived ones too; null when there's none. */
export async function findCatalogItem(
  token: string,
  organizationId: string,
  kind: CatalogKind,
  name: string,
): Promise<CatalogItem | null> {
  const items = await paged<CatalogItem>(
    token,
    `${organization(organizationId)}/${kind}`,
    { name, status: "all" },
  );
  return items.find((item) => item.name === name) ?? null;
}

export const createCatalogItem = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  body: { name: string; type?: "resource" | "files" },
) =>
  call<CatalogItem>(
    config.archeionUrl,
    `${organization(organizationId)}/${kind}`,
    token,
    { method: "POST", body },
  );

/** A draft version from a package (one draft at a time, a version once). */
export const createCatalogVersion = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  files: PackageFiles,
) =>
  call<CatalogVersion>(
    config.archeionUrl,
    `${itemPath(organizationId, kind, itemId)}/versions`,
    token,
    { method: "POST", body: { files } },
  );

/** The draft's package replaced, if it's still at `revision`. */
export const replaceCatalogVersion = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  versionId: string,
  revision: number,
  files: PackageFiles,
) =>
  call<CatalogVersion>(
    config.archeionUrl,
    `${itemPath(organizationId, kind, itemId)}/versions/${encodeURIComponent(versionId)}`,
    token,
    {
      method: "PUT",
      body: { files },
      headers: { "if-match": `"${revision}"` },
    },
  );

export const listCatalogVersions = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
) =>
  paged<CatalogVersion>(
    token,
    `${itemPath(organizationId, kind, itemId)}/versions`,
  );

/** Publishes a draft or deprecates a published version (`org:template:publish`). */
export const transitionCatalogVersion = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  versionId: string,
  action: "publish" | "deprecate",
  revision: number,
) =>
  call<CatalogVersion>(
    config.archeionUrl,
    `${itemPath(organizationId, kind, itemId)}/versions/${encodeURIComponent(versionId)}/${action}`,
    token,
    { method: "POST", headers: { "if-match": `"${revision}"` } },
  );

/** A signed download of a version's package (a zip; the URL expires). */
export const catalogPackage = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  versionId: string,
) =>
  call<PackageDownload>(
    config.archeionUrl,
    `${itemPath(organizationId, kind, itemId)}/versions/${encodeURIComponent(versionId)}/package`,
    token,
  );

/** Archives an item: no new versions, its name no longer resolves; final. */
export const archiveCatalogItem = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
) =>
  call<CatalogItem>(
    config.archeionUrl,
    `${itemPath(organizationId, kind, itemId)}/archive`,
    token,
    { method: "POST" },
  );

/** An item's shares with other organizations, revoked ones included. */
export const listItemShares = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
) =>
  paged<CatalogShare>(
    token,
    `${itemPath(organizationId, kind, itemId)}/shares`,
  );

/** Offers an item to another organization (`org:template:publish`). */
export const shareCatalogItem = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  recipientId: string,
) =>
  call<CatalogShare>(
    config.archeionUrl,
    `${itemPath(organizationId, kind, itemId)}/shares`,
    token,
    { method: "POST", body: { organizationId: recipientId } },
  );

export const revokeCatalogShare = (
  token: string,
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  shareId: string,
) =>
  call<CatalogShare>(
    config.archeionUrl,
    `${itemPath(organizationId, kind, itemId)}/shares/${encodeURIComponent(shareId)}/revoke`,
    token,
    { method: "POST" },
  );

const incomingPath = (organizationId: string, shareId: string) =>
  `${organization(organizationId)}/catalog-shares/${encodeURIComponent(shareId)}`;

/** What other organizations offered this one (revoked shares left out). */
export const listIncomingShares = (token: string, organizationId: string) =>
  paged<CatalogShare>(token, `${organization(organizationId)}/catalog-shares`);

export const getIncomingShare = (
  token: string,
  organizationId: string,
  shareId: string,
) =>
  call<CatalogShare>(
    config.archeionUrl,
    incomingPath(organizationId, shareId),
    token,
  );

/** Accepts or declines a share offered to the organization (`org:template:publish`). */
export const decideCatalogShare = (
  token: string,
  organizationId: string,
  shareId: string,
  decision: "accept" | "decline",
) =>
  call<CatalogShare>(
    config.archeionUrl,
    `${incomingPath(organizationId, shareId)}/${decision}`,
    token,
    { method: "POST" },
  );

/** A share's published and deprecated versions, while it's offered or accepted. */
export const listShareVersions = (
  token: string,
  organizationId: string,
  shareId: string,
) =>
  paged<CatalogVersion>(
    token,
    `${incomingPath(organizationId, shareId)}/versions`,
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
