import { describe, expect, it } from "vitest";

import {
  policyAttention,
  policyGroups,
  policySetRows,
  policySetState,
  policyTotals,
} from "./policies";

const set = (
  id: string,
  name: string,
  scope: "organization" | "project" | "agent",
  publishedVersionId: string | null,
  extra: { projectId?: string; status?: "active" | "archived" } = {},
) => ({
  id,
  name,
  description: "",
  scope,
  projectId: extra.projectId ?? null,
  status: extra.status ?? ("active" as const),
  publishedVersionId,
  updatedAt: "2026-12-01T00:00:00Z",
});

const version = (
  id: string,
  n: number,
  status: "draft" | "published" | "deprecated",
) => ({
  id,
  version: n,
  status,
  modules: [{ path: "tool.rego" }, { path: "tool_test.rego" }],
  publishedAt: status === "draft" ? null : "2026-12-01T00:00:00Z",
});

const rows = policySetRows(
  [
    set("p1", "No deletes", "project", null, { projectId: "proj" }),
    set("o1", "Baseline", "organization", "o1v1"),
    set("g1", "Careful", "agent", "g1v2"),
    set("g2", "Retired", "agent", null, { status: "archived" }),
  ],
  new Map([
    ["o1", [version("o1v1", 1, "published"), version("o1v2", 2, "draft")]],
    ["p1", [version("p1v1", 1, "draft")]],
    ["g1", [version("g1v1", 1, "deprecated"), version("g1v2", 2, "published")]],
    ["g2", [version("g2v1", 1, "deprecated")]],
  ]),
  new Map([["proj", "Website"]]),
  [
    { id: "a1", name: "Builder", policySetVersionId: "g1v1" },
    { id: "a2", name: "Reviewer", policySetVersionId: "g1v2" },
    { id: "a3", name: "Old", policySetVersionId: "g2v1" },
    { id: "a4", name: "Free", policySetVersionId: null },
  ],
);

describe("policySetRows", () => {
  it("joins versions, projects and the agents pinning each", () => {
    const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(byName.Baseline).toMatchObject({
      published: { version: 1, modules: 2 },
      draft: 2,
      versions: 2,
    });
    expect(byName["No deletes"].project).toEqual({
      id: "proj",
      name: "Website",
    });
    expect(byName.Careful.pinnedBy).toEqual([
      { id: "a1", name: "Builder", version: 1, current: false },
      { id: "a2", name: "Reviewer", version: 2, current: true },
    ]);
    expect(rows.at(-1)?.name).toBe("Retired");
  });

  it("groups them by scope, organization first", () => {
    expect(
      policyGroups(rows).map((g) => [g.value, g.rows.map((r) => r.name)]),
    ).toEqual([
      ["organization", ["Baseline"]],
      ["project", ["No deletes"]],
      ["agent", ["Careful", "Retired"]],
    ]);
  });
});

describe("policySetState", () => {
  it("says whether it applies", () => {
    expect(rows.map((r) => [r.name, policySetState(r).label])).toEqual([
      ["Baseline", "Version 1 applies"],
      ["Careful", "Version 2 applies"],
      ["No deletes", "Not enforced: nothing published"],
      ["Retired", "Archived"],
    ]);
  });
});

describe("policyAttention and totals", () => {
  it("names unenforced sets, stale pins and archived pinned sets", () => {
    expect(policyAttention(rows).map((a) => a.text)).toEqual([
      "No deletes has no published version, so it isn't enforced: version 1 is a draft.",
      "Builder pins version 1 of Careful, not the published one (2).",
      "Retired is archived, but Old still pins it.",
    ]);
  });

  it("counts", () => {
    expect(policyTotals(rows)).toEqual({
      sets: 3,
      enforced: 2,
      drafts: 2,
      pinningAgents: 3,
    });
  });
});
