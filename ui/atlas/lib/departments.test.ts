import { describe, expect, it } from "vitest";

import {
  contextOf,
  departmentAgents,
  departmentRows,
  filterDepartments,
  tabOf,
} from "./departments";

const departments = [
  {
    id: "d2",
    name: "Finance",
    slug: "finance",
    description: "Money",
    status: "active" as const,
  },
  {
    id: "d3",
    name: "Archive",
    slug: "old",
    description: "",
    status: "archived" as const,
  },
  {
    id: "d1",
    name: "Engineering",
    slug: "eng",
    description: "Builds things",
    status: "active" as const,
  },
];

const rows = departmentRows(
  departments,
  [
    { status: "active", departmentIds: ["d1"] },
    { status: "archived", departmentIds: ["d1"] },
  ],
  [{ departmentIds: ["d1", "d2"] }, { departmentIds: ["d1"] }],
  [
    { status: "active", departmentId: "d1" },
    { status: "archived", departmentId: "d1" },
  ],
);

describe("departmentRows", () => {
  it("counts active teams and projects and every person, archived last", () => {
    expect(
      rows.map((row) => [row.name, row.teams, row.people, row.projects]),
    ).toEqual([
      ["Engineering", 1, 2, 1],
      ["Finance", 0, 1, 0],
      ["Archive", 0, 0, 0],
    ]);
  });
});

describe("filterDepartments", () => {
  it("searches name, slug and description", () => {
    expect(filterDepartments(rows, "build", "all").map((r) => r.id)).toEqual([
      "d1",
    ]);
    expect(filterDepartments(rows, "OLD", "all").map((r) => r.id)).toEqual([
      "d3",
    ]);
  });
  it("filters by status", () => {
    expect(filterDepartments(rows, "", "active").map((r) => r.id)).toEqual([
      "d1",
      "d2",
    ]);
    expect(filterDepartments(rows, "", "archived").map((r) => r.id)).toEqual([
      "d3",
    ]);
  });
});

describe("tabOf", () => {
  it("takes a built tab, else the overview", () => {
    expect(tabOf("teams")).toBe("teams");
    expect(tabOf("knowledge")).toBe("knowledge");
    expect(tabOf("agents")).toBe("agents");
    expect(tabOf("applications")).toBe("overview");
    expect(tabOf("nonsense")).toBe("overview");
    expect(tabOf(undefined)).toBe("overview");
    expect(tabOf(["teams"])).toBe("overview");
  });
});

describe("contextOf", () => {
  it("describes the department", () => {
    expect(contextOf("Engineering", "Aether", 38, 4, 6)).toBe(
      "Engineering is part of Aether. It has 38 people across 4 teams, and 6 active projects.",
    );
    expect(contextOf("Finance", "Aether", 1, 0, 1)).toBe(
      "Finance is part of Aether. It has 1 person, in no team yet, and 1 active project.",
    );
    expect(contextOf("New", "Aether", 0, 0, 0)).toBe(
      "New is part of Aether. It has no people yet, and no active projects.",
    );
  });
});

describe("departmentAgents", () => {
  const item = (
    projectId: string | null,
    departmentId: string | null,
    status: string,
    agent: string | null,
  ) => ({
    projectId,
    departmentId,
    status,
    responsible: agent ? { kind: "agent" as const, id: agent } : null,
  });
  it("finds agents responsible for the department's work", () => {
    expect(
      departmentAgents(
        "d1",
        ["p1"],
        [
          item("p1", null, "todo", "a1"),
          item("p1", null, "done", "a1"),
          item(null, "d1", "in_progress", "a2"),
          item(null, "d1", "in_progress", "a2"),
          item("p2", null, "todo", "a3"),
          item(null, "d1", "cancelled", "a3"),
          item(null, "d1", "todo", null),
          {
            ...item("p1", null, "todo", null),
            responsible: { kind: "person" as const, id: "x" },
          },
        ],
        [
          {
            id: "a1",
            name: "Reviewer",
            description: "",
            status: "active",
            latestVersionId: "v1",
          },
          {
            id: "a2",
            name: "Builder",
            description: "",
            status: "archived",
            latestVersionId: null,
          },
        ],
      ).map((a) => [a.name, a.open, a.done, a.status, a.published]),
    ).toEqual([
      ["Builder", 2, 0, "archived", false],
      ["Reviewer", 1, 1, "active", true],
    ]);
  });
});
