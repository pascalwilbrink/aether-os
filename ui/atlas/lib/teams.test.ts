import { describe, expect, it } from "vitest";

import { filterTeams, teamCards, teamPeople, teamProjects } from "./teams";

const persons = [
  { id: "p1", name: "Maya Chen" },
  { id: "p2", name: "Ari Patel" },
  { id: "p3", name: "Sam Rivera" },
];
const departments = [
  { id: "d1", name: "Engineering" },
  { id: "d2", name: "Finance" },
];
const cards = teamCards(
  [
    {
      id: "t2",
      name: "Platform",
      slug: "platform",
      description: "Infra",
      status: "active",
      departmentIds: ["d1"],
    },
    {
      id: "t1",
      name: "Old",
      slug: "old",
      description: "",
      status: "archived",
      departmentIds: ["d2"],
    },
    {
      id: "t3",
      name: "Floaters",
      slug: "floaters",
      description: "",
      status: "active",
      departmentIds: [],
    },
  ],
  new Map([
    ["t2", ["p2", "p1", "gone"]],
    ["t1", ["p3"]],
  ]),
  persons,
  departments,
);

describe("teamCards", () => {
  it("names departments and members (sorted), archived last", () => {
    expect(cards.map((c) => c.name)).toEqual(["Floaters", "Platform", "Old"]);
    const platform = cards[1];
    expect(platform.departments).toEqual([{ id: "d1", name: "Engineering" }]);
    expect(platform.members.map((m) => m.name)).toEqual([
      "Ari Patel",
      "Maya Chen",
    ]);
  });
});

describe("filterTeams", () => {
  const ids = (q: string, d: string, s: "all" | "active" | "archived") =>
    filterTeams(cards, q, d, s).map((c) => c.id);
  it("searches names, departments and members", () => {
    expect(ids("maya", "all", "all")).toEqual(["t2"]);
    expect(ids("finance", "all", "all")).toEqual(["t1"]);
  });
  it("filters by department and status", () => {
    expect(ids("", "d1", "all")).toEqual(["t2"]);
    expect(ids("", "none", "all")).toEqual(["t3"]);
    expect(ids("", "all", "active")).toEqual(["t3", "t2"]);
  });
});

describe("teamPeople", () => {
  it("counts people in active teams once, and those in none", () => {
    expect(teamPeople(cards, persons)).toEqual({ inTeams: 2, withoutTeam: 1 });
  });
});

describe("teamProjects", () => {
  it("lists projects with the team's work, most open first", () => {
    const work = (teamId: string | null, status: string, blocked = false) => ({
      teamId,
      status,
      blocked,
    });
    expect(
      teamProjects("t1", [
        {
          id: "a",
          name: "Apollo",
          work: [work("t1", "done"), work("t2", "todo")],
        },
        {
          id: "b",
          name: "Gemini",
          work: [
            work("t1", "todo", true),
            work("t1", "in_progress"),
            work("t1", "cancelled"),
          ],
        },
        { id: "c", name: "Mercury", work: [work(null, "todo")] },
      ]),
    ).toEqual([
      { id: "b", name: "Gemini", total: 2, done: 0, open: 2, blocked: 1 },
      { id: "a", name: "Apollo", total: 1, done: 1, open: 0, blocked: 0 },
    ]);
  });
});
