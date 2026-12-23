import "server-only";

import { config } from "../config";
import type {
  PolicyCheck,
  PolicySet,
  PolicySetVersion,
  ThemisSchema,
} from "./index";
import { call } from "./http";

type Page<T> = { items: T[]; nextCursor: string | null };

const themis = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.themisUrl, path, token, init);

const setsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/policy-sets`;
const versionsOf = (organizationId: string, policySetId: string) =>
  `${setsOf(organizationId)}/${policySetId}/versions`;

/** The organization's and agent sets, or with `projectId` that project's. Newest first. */
export function listPolicySets(
  token: string,
  organizationId: string,
  projectId?: string,
) {
  const query = new URLSearchParams({ limit: "100" });
  if (projectId) query.set("projectId", projectId);
  return themis<Page<PolicySet>>(`${setsOf(organizationId)}?${query}`, token);
}

export const getPolicySet = (
  token: string,
  organizationId: string,
  policySetId: string,
) => themis<PolicySet>(`${setsOf(organizationId)}/${policySetId}`, token);

export const createPolicySet = (
  token: string,
  organizationId: string,
  body: ThemisSchema<"CreatePolicySetRequest">,
) => themis<PolicySet>(setsOf(organizationId), token, { method: "POST", body });

export const archivePolicySet = (
  token: string,
  organizationId: string,
  policySetId: string,
) =>
  themis<PolicySet>(`${setsOf(organizationId)}/${policySetId}/archive`, token, {
    method: "POST",
  });

export const listPolicySetVersions = (
  token: string,
  organizationId: string,
  policySetId: string,
) =>
  themis<Page<PolicySetVersion>>(
    `${versionsOf(organizationId, policySetId)}?limit=100`,
    token,
  );

export const createPolicySetVersion = (
  token: string,
  organizationId: string,
  policySetId: string,
  body: ThemisSchema<"PolicySetVersionRequest">,
) =>
  themis<PolicySetVersion>(versionsOf(organizationId, policySetId), token, {
    method: "POST",
    body,
  });

/** Replaces a draft's modules and params. */
export const updatePolicySetVersion = (
  token: string,
  organizationId: string,
  policySetId: string,
  versionId: string,
  body: ThemisSchema<"PolicySetVersionRequest">,
) =>
  themis<PolicySetVersion>(
    `${versionsOf(organizationId, policySetId)}/${versionId}`,
    token,
    { method: "PUT", body },
  );

/** OPA's verdict on a version, without publishing it. */
export const checkPolicySetVersion = (
  token: string,
  organizationId: string,
  policySetId: string,
  versionId: string,
) =>
  themis<PolicyCheck>(
    `${versionsOf(organizationId, policySetId)}/${versionId}/check`,
    token,
    { method: "POST" },
  );

const versionAction =
  (action: "publish" | "deprecate") =>
  (
    token: string,
    organizationId: string,
    policySetId: string,
    versionId: string,
  ) =>
    themis<PolicySetVersion>(
      `${versionsOf(organizationId, policySetId)}/${versionId}/${action}`,
      token,
      { method: "POST" },
    );

/** Checks it with OPA, then publishes it (the set's published one is deprecated). */
export const publishPolicySetVersion = versionAction("publish");
export const deprecatePolicySetVersion = versionAction("deprecate");
