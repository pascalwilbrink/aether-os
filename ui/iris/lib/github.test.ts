import { describe, expect, it } from "vitest";

import type { Repository, RepositoryLink } from "./api/proxenos";
import {
  linkableRepositories,
  repositoryChoices,
} from "./github";

const repository = (
  id: string,
  fullName: string,
  status: Repository["status"] = "available",
): Repository => ({
  id,
  organizationId: "org",
  installationId: "installation",
  externalId: id,
  fullName,
  defaultBranch: "main",
  private: true,
  status,
  createdAt: "2026-11-18T00:00:00.000Z",
  updatedAt: "2026-11-18T00:00:00.000Z",
});

const link = (id: string, repo: Repository): RepositoryLink => ({
  id,
  organizationId: "org",
  projectId: "project",
  repository: repo,
  createdBy: "user-1",
  createdAt: "2026-11-18T00:00:00.000Z",
});

describe("repositories", () => {
  const api = repository("1", "acme/api");
  const web = repository("2", "acme/web");
  const docs = repository("3", "acme/docs");
  const gone = repository("4", "acme/old", "removed");

  it("offers the available repositories a project hasn't linked, by name", () => {
    expect(
      linkableRepositories([web, gone, api, docs], [link("l1", api)]).map(
        (r) => r.fullName,
      ),
    ).toEqual(["acme/docs", "acme/web"]);
  });

  it("lets tasks choose among the project's links", () => {
    expect(
      repositoryChoices([link("l2", web), link("l1", api), link("l3", gone)]),
    ).toEqual([
      { id: "l1", name: "acme/api" },
      { id: "l2", name: "acme/web" },
    ]);
  });
});
