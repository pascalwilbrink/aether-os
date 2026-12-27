import "server-only";

import { config } from "../config";
import type { components } from "./generated/themis-api";
import { all, call, type Page } from "./http";

/**
 * Themis's policy sets and their versions, read for the Policies page
 * (written, checked and published in Iris). Types generated from
 * contracts/themis.openapi.yaml (`pnpm generate:api`).
 */
export type PolicySet = components["schemas"]["PolicySetResponse"];
export type PolicySetVersion =
  components["schemas"]["PolicySetVersionResponse"];
export type PolicySetScope = components["schemas"]["PolicySetScope"];

const sets = (organizationId: string) =>
  `/v1/organizations/${organizationId}/policy-sets`;

const paged = <T>(
  token: string,
  path: string,
  query: Record<string, string> = {},
) =>
  all((cursor) => {
    const search = new URLSearchParams({ limit: "100", ...query });
    if (cursor) search.set("cursor", cursor);
    return call<Page<T>>(config.themisUrl, `${path}?${search}`, token);
  });

/** The organization's and agent sets, or with `projectId` that project's (`org:read`). */
export const listPolicySets = (
  token: string,
  organizationId: string,
  projectId?: string,
) =>
  paged<PolicySet>(token, sets(organizationId), projectId ? { projectId } : {});

export const listPolicySetVersions = (
  token: string,
  organizationId: string,
  policySetId: string,
) =>
  paged<PolicySetVersion>(
    token,
    `${sets(organizationId)}/${policySetId}/versions`,
  );
