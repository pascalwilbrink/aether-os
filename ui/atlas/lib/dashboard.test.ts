import { describe, expect, it } from "vitest";

import {
  activity,
  attention,
  firstName,
  greeting,
  stats,
  structure,
  timeAgo,
  type DashboardInput,
} from "./dashboard";

const NOW = new Date("2026-11-26T10:00:00Z");
const at = (iso: string) => ({ createdAt: iso, updatedAt: iso });

const input: DashboardInput = {
  departments: [
    {
      id: "d1",
      name: "Engineering",
      status: "active",
      ...at("2026-01-01T00:00:00Z"),
    },
    {
      id: "d2",
      name: "Finance",
      status: "active",
      ...at("2026-01-02T00:00:00Z"),
    },
    {
      id: "d3",
      name: "Old",
      status: "archived",
      ...at("2026-01-03T00:00:00Z"),
    },
  ],
  teams: [
    {
      id: "t1",
      name: "Platform",
      status: "active",
      departmentIds: ["d1"],
      ...at("2026-02-01T00:00:00Z"),
    },
    {
      id: "t2",
      name: "Tiger",
      status: "active",
      departmentIds: [],
      ...at("2026-02-02T00:00:00Z"),
    },
  ],
  persons: [
    {
      id: "p1",
      name: "Ada",
      userId: "u1",
      departmentIds: ["d1"],
      ...at("2026-11-02T00:00:00Z"),
    },
    {
      id: "p2",
      name: "Bo",
      userId: null,
      departmentIds: ["d1"],
      ...at("2026-10-02T00:00:00Z"),
    },
    {
      id: "p3",
      name: "Cy",
      userId: "u3",
      departmentIds: [],
      createdAt: "2026-03-01T00:00:00Z",
      updatedAt: "2026-11-25T10:00:00Z",
    },
  ],
  projects: [
    {
      id: "r1",
      name: "Apollo",
      status: "active",
      departmentId: "d1",
      ...at("2026-04-01T00:00:00Z"),
    },
    {
      id: "r2",
      name: "Gemini",
      status: "active",
      departmentId: null,
      ...at("2026-04-02T00:00:00Z"),
    },
    {
      id: "r3",
      name: "Mercury",
      status: "archived",
      departmentId: "d1",
      ...at("2026-04-03T00:00:00Z"),
    },
  ],
  agents: [
    {
      id: "a1",
      name: "Reviewer",
      status: "active",
      latestVersionId: "v1",
      ...at("2026-11-26T09:00:00Z"),
    },
    {
      id: "a2",
      name: "Drafter",
      status: "active",
      latestVersionId: null,
      ...at("2026-05-01T00:00:00Z"),
    },
    {
      id: "a3",
      name: "Gone",
      status: "archived",
      latestVersionId: null,
      ...at("2026-05-02T00:00:00Z"),
    },
  ],
  councils: [],
};

describe("greeting", () => {
  it("follows the time of day", () => {
    expect(greeting(8)).toBe("Good morning");
    expect(greeting(12)).toBe("Good afternoon");
    expect(greeting(19)).toBe("Good evening");
  });
  it("takes the first name", () => {
    expect(firstName("Alex Morgan")).toBe("Alex");
  });
});

describe("stats", () => {
  it("counts what's active", () => {
    expect(stats(input, NOW)).toEqual({
      people: { count: 3, newThisMonth: 1, signedUp: 2 },
      departments: { count: 2, archived: 1 },
      teams: { count: 2, withoutDepartment: 1 },
      projects: { count: 2, inDepartments: 1 },
      agents: { count: 2, published: 1 },
      councils: { count: 0, published: 0 },
    });
  });
  it("leaves out Agora's counts when it didn't answer", () => {
    const result = stats({ ...input, agents: null, councils: null }, NOW);
    expect(result.agents).toBeNull();
    expect(result.councils).toBeNull();
  });
});

describe("structure", () => {
  it("summarizes active departments, largest first", () => {
    expect(structure(input)).toEqual([
      { id: "d1", name: "Engineering", people: 2, teams: 1, projects: 1 },
      { id: "d2", name: "Finance", people: 0, teams: 0, projects: 0 },
    ]);
  });
});

describe("attention", () => {
  it("lists what needs an admin, most pressing first", () => {
    expect(attention(input).map((item) => [item.key, item.title])).toEqual([
      ["agents-unpublished", "1 agent has no published version"],
      ["departments-empty", "1 department has no people"],
      ["people-not-signed-up", "1 person hasn't signed up"],
      ["people-without-department", "1 person isn't in a department"],
      ["teams-without-department", "1 team isn't in a department"],
    ]);
  });
  it("is empty when all is well", () => {
    expect(
      attention({
        ...input,
        departments: [],
        teams: [],
        persons: [],
        agents: null,
      }),
    ).toEqual([]);
  });
});

describe("activity", () => {
  it("lists the latest changes, newest first", () => {
    expect(activity(input, 3).map((item) => [item.title, item.href])).toEqual([
      ["Agent Reviewer created", "/agents/a1"],
      ["Person Cy updated", "/people/p3"],
      ["Person Ada created", "/people/p1"],
    ]);
  });
});

describe("timeAgo", () => {
  it("says how long ago", () => {
    expect(timeAgo("2026-11-26T09:59:30Z", NOW)).toBe("just now");
    expect(timeAgo("2026-11-26T09:55:00Z", NOW)).toBe("5 minutes ago");
    expect(timeAgo("2026-11-26T09:00:00Z", NOW)).toBe("1 hour ago");
    expect(timeAgo("2026-11-24T10:00:00Z", NOW)).toBe("2 days ago");
    expect(timeAgo("2026-01-05T10:00:00Z", NOW)).toBe("Jan 5, 2026");
  });
});
