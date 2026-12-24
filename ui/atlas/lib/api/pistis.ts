import "server-only";

import { config } from "../config";
import type { components } from "./generated/pistis-api";
import { all, call, type Page } from "./http";

/** Pistis types, generated from contracts/pistis.openapi.yaml (`pnpm generate:api`). */
export type OrganizationUser =
  components["schemas"]["OrganizationUserResponse"];
export type ServiceAccount = components["schemas"]["ServiceAccountResponse"];
export type ApiKey = components["schemas"]["ApiKeyResponse"];
export type CreatedApiKey = components["schemas"]["CreatedApiKeyResponse"];

/** The organization's users (its members) with their profiles (`member:read`). */
export const listOrganizationUsers = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<OrganizationUser>>(
      config.pistisUrl,
      `/v1/organizations/${organizationId}/users?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      token,
    ),
  );

/** The organization's service accounts (`member:read`): what tasks and automations run as. */
export const listServiceAccounts = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<ServiceAccount>>(
      config.pistisUrl,
      `/v1/organizations/${organizationId}/service-accounts?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      token,
    ),
  );

/** A new service account (`service-account:manage`); its roles are Polis memberships. */
export const createServiceAccount = (
  token: string,
  organizationId: string,
  body: components["schemas"]["CreateServiceAccountRequest"],
) =>
  call<ServiceAccount>(
    config.pistisUrl,
    `/v1/organizations/${organizationId}/service-accounts`,
    token,
    { method: "POST", body },
  );

/** Disables it (its tokens and API keys stop working), or enables it again. */
export const setServiceAccountEnabled = (
  token: string,
  organizationId: string,
  serviceAccountId: string,
  enabled: boolean,
) =>
  call<ServiceAccount>(
    config.pistisUrl,
    `/v1/organizations/${organizationId}/service-accounts/${serviceAccountId}/${enabled ? "enable" : "disable"}`,
    token,
    { method: "POST" },
  );

/** One service account (`member:read`). */
export const getServiceAccount = (
  token: string,
  organizationId: string,
  serviceAccountId: string,
) =>
  call<ServiceAccount>(
    config.pistisUrl,
    `/v1/organizations/${organizationId}/service-accounts/${serviceAccountId}`,
    token,
  );

const apiKeysPath = (organizationId: string, serviceAccountId: string) =>
  `/v1/organizations/${organizationId}/service-accounts/${serviceAccountId}/api-keys`;

/** A service account's API keys, working and expired (`member:read`); never the keys themselves. */
export const listApiKeys = (
  token: string,
  organizationId: string,
  serviceAccountId: string,
) =>
  all((cursor) =>
    call<Page<ApiKey>>(
      config.pistisUrl,
      `${apiKeysPath(organizationId, serviceAccountId)}?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      token,
    ),
  );

/** A new API key (`service-account:manage`): the key itself is in this answer only. */
export const createApiKey = (
  token: string,
  organizationId: string,
  serviceAccountId: string,
  body: components["schemas"]["CreateApiKeyRequest"],
) =>
  call<CreatedApiKey>(
    config.pistisUrl,
    apiKeysPath(organizationId, serviceAccountId),
    token,
    {
      method: "POST",
      body,
    },
  );

/** Revokes a key (`service-account:manage`): it stops working at once. */
export const revokeApiKey = (
  token: string,
  organizationId: string,
  serviceAccountId: string,
  apiKeyId: string,
) =>
  call<void>(
    config.pistisUrl,
    `${apiKeysPath(organizationId, serviceAccountId)}/${apiKeyId}`,
    token,
    { method: "DELETE" },
  );
