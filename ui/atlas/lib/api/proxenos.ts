import "server-only";

import { config } from "../config";
import type { components } from "./generated/proxenos-api";
import { all, call, type Page } from "./http";

/**
 * Proxenos: the GitHub App's installations and the repositories they cover.
 * Linking a repository to a project is done in Iris, on the project's page.
 * Types generated from contracts/proxenos.openapi.yaml (`pnpm generate:api`).
 */
type Schemas = components["schemas"];
export type Installation = Schemas["InstallationResponse"];
export type Repository = Schemas["RepositoryResponse"];

const org = (organizationId: string) => `/v1/organizations/${organizationId}`;
const query = (cursor: string | null) => {
  const search = new URLSearchParams({ limit: "100" });
  if (cursor) search.set("cursor", cursor);
  return search.toString();
};

/**
 * Starts connecting the GitHub App (`org:manage`): GitHub's installation
 * page to send the person to (with a single-use state). GitHub and Proxenos
 * bring them back to `returnTo`, a path in Atlas.
 */
export const connectGitHub = (
  token: string,
  organizationId: string,
  returnTo: string,
) =>
  call<Schemas["GitHubConnectResponse"]>(
    config.proxenosUrl,
    `${org(organizationId)}/github/connect`,
    token,
    { method: "POST", body: { returnTo } },
  );

export const listInstallations = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<Installation>>(
      config.proxenosUrl,
      `${org(organizationId)}/installations?${query(cursor)}`,
      token,
    ),
  );

/** Reads an installation from GitHub again (e.g. after a missed webhook). */
export const syncInstallation = (
  token: string,
  organizationId: string,
  installationId: string,
) =>
  call<Installation>(
    config.proxenosUrl,
    `${org(organizationId)}/installations/${installationId}/sync`,
    token,
    { method: "POST" },
  );

/** The repositories the installations cover, by full name. */
export const listRepositories = (token: string, organizationId: string) =>
  all((cursor) =>
    call<Page<Repository>>(
      config.proxenosUrl,
      `${org(organizationId)}/repositories?${query(cursor)}`,
      token,
    ),
  );
