import { describe, expect, it } from "vitest";

import { isCurrent, SIDEBAR } from "./sidebar";

const ORG = "0b0f6a52-4a5d-4c0e-9d7e-1f2a3b4c5d6e";

describe("isCurrent", () => {
  it("marks the dashboard only on its own page", () => {
    expect(isCurrent(`/orgs/${ORG}`, ORG, "")).toBe(true);
    expect(isCurrent(`/orgs/${ORG}/teams`, ORG, "")).toBe(false);
  });

  it("marks a section on its pages and those below", () => {
    expect(isCurrent(`/orgs/${ORG}/teams`, ORG, "/teams")).toBe(true);
    expect(isCurrent(`/orgs/${ORG}/teams/abc`, ORG, "/teams")).toBe(true);
    expect(isCurrent(`/orgs/${ORG}/teamsx`, ORG, "/teams")).toBe(false);
    expect(isCurrent(`/orgs/${ORG}/people`, ORG, "/teams")).toBe(false);
  });
});

describe("SIDEBAR", () => {
  it("links every page Atlas has", () => {
    const paths = SIDEBAR.flatMap((group) => group.items)
      .map((item) => item.path)
      .filter((path) => path !== undefined);
    expect(paths).toEqual([
      "",
      "/departments",
      "/teams",
      "/people",
      "/projects",
      "/agents",
      "/councils",
      "/knowledge",
      "/reviews",
      "/integrations",
      "/models",
      "/members",
      "/invitations",
    ]);
  });
});
