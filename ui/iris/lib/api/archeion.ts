import "server-only";

import { config } from "../config";
import type { CatalogShare, CatalogStarterKit, CatalogTemplate } from "./index";
import { call, orUnavailable } from "./http";
import { scaffoldOptions, type ScaffoldSource } from "../scaffolds";

type Page<T> = { items: T[]; nextCursor: string | null };

const archeion = <T>(path: string, token: string) =>
  call<T>(config.archeionUrl, path, token);

/** The organization's file templates (one page of 100, newest first). */
export const listFileTemplates = (token: string, organizationId: string) =>
  archeion<Page<CatalogTemplate>>(
    `/v1/organizations/${organizationId}/templates?type=files&limit=100`,
    token,
  );

/** The organization's starter kits (one page of 100, newest first). */
export const listStarterKits = (token: string, organizationId: string) =>
  archeion<Page<CatalogStarterKit>>(
    `/v1/organizations/${organizationId}/starter-kits?limit=100`,
    token,
  );

/** The shared catalog's file templates (the platform's own; one page of 100). */
export const listSharedFileTemplates = (token: string) =>
  archeion<Page<CatalogTemplate>>(
    "/v1/shared/templates?type=files&limit=100",
    token,
  );

/** The shared catalog's starter kits (one page of 100). */
export const listSharedStarterKits = (token: string) =>
  archeion<Page<CatalogStarterKit>>("/v1/shared/starter-kits?limit=100", token);

/**
 * What other organizations shared with this one and it accepted (one page
 * of 100): their published versions scaffold here too.
 */
export const listAcceptedShares = (token: string, organizationId: string) =>
  archeion<Page<CatalogShare>>(
    `/v1/organizations/${organizationId}/catalog-shares?status=accepted&limit=100`,
    token,
  );

/**
 * What a task can be scaffolded from: the organization's, what other
 * organizations shared with it, then the shared catalog's; none when
 * Archeion doesn't answer.
 */
export async function scaffoldChoices(token: string, organizationId: string) {
  const [templates, kits, accepted, sharedTemplates, sharedKits] =
    await Promise.all([
      orUnavailable(listFileTemplates(token, organizationId)),
      orUnavailable(listStarterKits(token, organizationId)),
      orUnavailable(listAcceptedShares(token, organizationId)),
      orUnavailable(listSharedFileTemplates(token)),
      orUnavailable(listSharedStarterKits(token)),
    ]);
  return scaffoldOptions(
    templates.items,
    kits.items,
    { templates: sharedTemplates.items, kits: sharedKits.items },
    accepted.items,
  );
}

/**
 * A scaffold version's parameters' JSON Schema, read where its option says
 * it comes from (the organization's catalog, the platform's or an accepted
 * share), with the person's token.
 */
export async function scaffoldParametersSchema(
  token: string,
  organizationId: string,
  source: ScaffoldSource,
  versionId: string,
): Promise<unknown> {
  const items = source.kind === "starter-kit" ? "starter-kits" : "templates";
  const version = encodeURIComponent(versionId);
  const path =
    source.from === "share"
      ? `/v1/organizations/${organizationId}/catalog-shares/${encodeURIComponent(source.shareId)}/versions/${version}`
      : source.from === "shared"
        ? `/v1/shared/${items}/${encodeURIComponent(source.itemId)}/versions/${version}`
        : `/v1/organizations/${organizationId}/${items}/${encodeURIComponent(source.itemId)}/versions/${version}`;
  const found = await archeion<{ parametersSchema?: unknown }>(path, token);
  return found.parametersSchema ?? {};
}
