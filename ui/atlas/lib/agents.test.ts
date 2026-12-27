import { describe, expect, it } from "vitest";

import {
  agentActivity,
  agentCards,
  agentTotals,
  chipsOf,
  filterAgents,
  versionChanges,
} from "./agents";

const version = (
  id: string,
  n: number,
  status: "draft" | "published" | "deprecated",
  createdAt = "2026-01-01T00:00:00Z",
) => ({
  id,
  version: n,
  status,
  model: { provider: "anthropic", model: "claude-sonnet-5-5" },
  capabilities: ["code-review"],
  tools: [
    { name: "github", enabled: true },
    { name: "jira", enabled: false },
  ],
  skills: [{ name: "code-review", enabled: true }],
  createdAt,
});

const agent = (
  id: string,
  name: string,
  latestVersionId: string | null,
  status: "active" | "archived" = "active",
) => ({
  id,
  name,
  description: `${name} agent`,
  status,
  latestVersionId,
  updatedAt: "2026-01-01T00:00:00Z",
});

const cards = agentCards(
  [
    agent("a2", "Reviewer", "v2"),
    agent("a1", "Drafter", null),
    agent("a3", "Empty", null),
    agent("a4", "Old", null, "archived"),
  ],
  new Map([
    [
      "a2",
      [
        version("v1", 1, "deprecated"),
        version("v2", 2, "published", "2026-05-01T00:00:00Z"),
        version("v3", 3, "draft"),
      ],
    ],
    ["a1", [version("v4", 1, "draft")]],
  ]),
);

describe("agentCards", () => {
  it("takes the published version's details, archived last", () => {
    expect(cards.map((c) => [c.name, c.publication])).toEqual([
      ["Drafter", "draft"],
      ["Empty", "none"],
      ["Reviewer", "published"],
      ["Old", "none"],
    ]);
    const reviewer = cards[2];
    expect(reviewer).toMatchObject({
      version: 2,
      model: "claude-sonnet-5-5",
      tools: ["github"],
      versions: 3,
      drafts: 1,
      updatedAt: "2026-05-01T00:00:00Z",
    });
    expect(chipsOf(reviewer)).toEqual(["code-review", "github"]);
  });
});

describe("filterAgents", () => {
  const ids = (
    q: string,
    s: "active" | "archived" | "all",
    p: "published" | "draft" | "none" | "all",
  ) => filterAgents(cards, q, s, p).map((c) => c.id);
  it("searches names, models and chips", () => {
    expect(ids("github", "all", "all")).toEqual(["a2"]);
    expect(ids("sonnet", "all", "all")).toEqual(["a2"]);
    expect(ids("drafter", "all", "all")).toEqual(["a1"]);
  });
  it("filters by status and publication", () => {
    expect(ids("", "active", "all")).toEqual(["a1", "a3", "a2"]);
    expect(ids("", "all", "none")).toEqual(["a3", "a4"]);
  });
});

describe("agentTotals", () => {
  it("counts the active ones that can't run", () => {
    expect(agentTotals(cards)).toEqual({
      total: 4,
      active: 3,
      published: 1,
      needsAttention: 2,
    });
  });
});

describe("agentActivity", () => {
  it("lists what happened, newest first", () => {
    const events = agentActivity(
      {
        status: "archived",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-06-01T00:00:00Z",
        createdBy: "u1",
      },
      [
        {
          id: "v1",
          version: 1,
          status: "deprecated",
          createdAt: "2026-02-01T00:00:00Z",
          createdBy: "u2",
          publishedAt: "2026-02-02T00:00:00Z",
        },
        {
          id: "v2",
          version: 2,
          status: "draft",
          createdAt: "2026-03-01T00:00:00Z",
          createdBy: "u1",
          publishedAt: null,
        },
      ],
      (sub) => (sub === "u1" ? "Maya Chen" : "Unknown"),
    );
    expect(events.map((e) => [e.title, e.detail])).toEqual([
      ["Agent archived", "Agora"],
      ["Version 2 written", "Agora · Maya Chen"],
      ["Version 1 published", "Agora · since deprecated"],
      ["Version 1 written", "Agora · Unknown"],
      ["Agent created", "Agora · Maya Chen"],
    ]);
  });
});

describe("agentActivity for a council", () => {
  it("names the council", () => {
    const events = agentActivity(
      {
        status: "active",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        createdBy: "u1",
      },
      [],
      () => "Maya",
      "Council",
    );
    expect(events.map((e) => e.title)).toEqual(["Council created"]);
  });
});

describe("versionChanges", () => {
  const base = {
    model: { provider: "anthropic", model: "claude-sonnet-5-5" },
    instructions: "Do it.",
    capabilities: ["review"],
    tools: [{ name: "github", enabled: true }],
    skills: [{ name: "style", version: "1", enabled: true }],
    runtime: { executionMode: "standard", sandboxRequired: false },
  };
  it("says what changed", () => {
    expect(versionChanges(null, base)).toBe("First version");
    expect(versionChanges(base, base)).toBe("No changes");
    expect(
      versionChanges(base, {
        ...base,
        model: { provider: "openai", model: "gpt-5" },
        capabilities: ["review", "incident-response"],
        tools: [],
        skills: [{ name: "style", version: "2", enabled: true }],
      }),
    ).toBe("Model gpt-5; added incident-response; removed github; style v2");
    expect(versionChanges(base, { ...base, instructions: "Do it well." })).toBe(
      "Instructions",
    );
  });
});
