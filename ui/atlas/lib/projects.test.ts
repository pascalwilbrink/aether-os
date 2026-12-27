import { describe, expect, it } from "vitest";

import {
  filterProjects,
  healthOf,
  healthSummary,
  progressOf,
  projectTotals,
  recentWork,
  statusCounts,
  timeline,
  workByTeam,
  type ProjectCard,
} from "./projects";

const NOW = new Date("2026-11-26T10:00:00Z");
const item = (
  status:
    | "backlog"
    | "todo"
    | "in_progress"
    | "in_review"
    | "done"
    | "cancelled",
  extra: Partial<{ blocked: boolean; dueAt: string; teamId: string }> = {},
) => ({ status, blocked: false, dueAt: null, teamId: null, ...extra });

describe("progressOf", () => {
  it("counts done of the work that isn't cancelled", () => {
    const progress = progressOf(
      [
        item("done", { teamId: "t1" }),
        item("in_progress", { teamId: "t1", dueAt: "2026-12-01T00:00:00Z" }),
        item("todo", {
          blocked: true,
          dueAt: "2026-11-20T00:00:00Z",
          teamId: "t2",
        }),
        item("cancelled"),
      ],
      NOW,
    );
    expect(progress).toEqual({
      total: 3,
      done: 1,
      active: 1,
      blocked: 1,
      overdue: 1,
      nextDue: "2026-11-20T00:00:00Z",
      percent: 33,
      teamIds: ["t1", "t2"],
    });
  });
  it("has no percentage without work", () => {
    expect(progressOf([], NOW).percent).toBeNull();
  });
});

describe("healthOf", () => {
  const p = (items: ReturnType<typeof item>[]) => progressOf(items, NOW);
  it("says how a project is doing", () => {
    expect(healthOf("archived", null)).toBe("archived");
    expect(healthOf("active", null)).toBe("unknown");
    expect(healthOf("active", p([]))).toBe("not_started");
    expect(healthOf("active", p([item("todo")]))).toBe("not_started");
    expect(healthOf("active", p([item("done"), item("cancelled")]))).toBe(
      "completed",
    );
    expect(
      healthOf("active", p([item("done"), item("todo", { blocked: true })])),
    ).toBe("at_risk");
    expect(
      healthOf(
        "active",
        p([item("in_progress", { dueAt: "2026-11-01T00:00:00Z" })]),
      ),
    ).toBe("at_risk");
    expect(healthOf("active", p([item("done"), item("todo")]))).toBe(
      "on_track",
    );
  });
});

const card = (id: string, extra: Partial<ProjectCard>): ProjectCard => ({
  id,
  name: id,
  slug: id,
  description: "",
  department: null,
  health: "on_track",
  progress: progressOf([item("done"), item("todo")], NOW),
  people: [],
  serviceAccounts: 0,
  ...extra,
});

const cards = [
  card("apollo", {
    department: { id: "d1", name: "Engineering" },
    people: [{ id: "u1", name: "Maya" }],
  }),
  card("gemini", { health: "at_risk" }),
  card("mercury", { health: "archived", progress: null }),
];

describe("filterProjects", () => {
  const ids = (q: string, h: Parameters<typeof filterProjects>[2], d: string) =>
    filterProjects(cards, q, h, d).map((c) => c.id);
  it("searches, and filters by health and department", () => {
    expect(ids("maya", "all", "all")).toEqual(["apollo"]);
    expect(ids("engineering", "all", "all")).toEqual(["apollo"]);
    expect(ids("", "open", "all")).toEqual(["apollo", "gemini"]);
    expect(ids("", "at_risk", "all")).toEqual(["gemini"]);
    expect(ids("", "all", "none")).toEqual(["gemini", "mercury"]);
  });
});

describe("projectTotals", () => {
  it("totals the projects that aren't archived", () => {
    expect(projectTotals(cards)).toEqual({
      projects: 2,
      inProgress: 2,
      atRisk: 1,
      teams: 0,
      averagePercent: 50,
      ergonAnswered: true,
    });
  });
});

describe("a project's page", () => {
  const dated = (
    id: string,
    status: Parameters<typeof item>[0],
    extra: Partial<{
      blocked: boolean;
      dueAt: string;
      teamId: string;
      startedAt: string;
      updatedAt: string;
    }> = {},
  ) => ({
    id,
    title: id,
    startedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...item(status, extra),
    ...extra,
  });
  const work = [
    dated("a", "done", {
      teamId: "t1",
      startedAt: "2026-02-01T00:00:00Z",
      updatedAt: "2026-03-01T00:00:00Z",
    }),
    dated("b", "in_progress", {
      teamId: "t1",
      startedAt: "2026-01-15T00:00:00Z",
      dueAt: "2026-12-18T00:00:00Z",
    }),
    dated("c", "todo", {
      teamId: "t2",
      dueAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-11-01T00:00:00Z",
    }),
    dated("d", "cancelled", { teamId: "t2", dueAt: "2027-01-01T00:00:00Z" }),
  ];

  it("counts work by status", () => {
    expect(statusCounts(work).map((s) => s.count)).toEqual([0, 1, 1, 0, 1]);
  });
  it("finds the start and the target", () => {
    expect(timeline(work)).toEqual({
      start: "2026-01-15T00:00:00Z",
      target: "2026-12-18T00:00:00Z",
    });
    expect(timeline([])).toEqual({ start: null, target: null });
  });
  it("groups work by team", () => {
    expect(workByTeam(work, [{ id: "t1", name: "Platform" }])).toEqual([
      { id: "t1", name: "Platform", open: 1, done: 1 },
      { id: "t2", name: "Unknown team", open: 1, done: 0 },
    ]);
  });
  it("lists recent changes first", () => {
    expect(recentWork(work, 2).map((w) => w.id)).toEqual(["c", "a"]);
  });
  it("explains the health", () => {
    const progress = progressOf(work, NOW);
    expect(healthSummary("on_track", progress, 2)).toEqual({
      title: "Project is on track",
      detail:
        "1 item is being worked on across 2 teams; nothing is blocked or overdue.",
    });
    expect(
      healthSummary("at_risk", { ...progress, blocked: 2, overdue: 1 }, 0)
        .detail,
    ).toBe("2 items are blocked and 1 item is overdue.");
  });
});
