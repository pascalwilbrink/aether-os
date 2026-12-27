import { describe, expect, it } from "vitest";

import {
  councilCards,
  councilTotals,
  filterCouncils,
  participants,
} from "./councils";

const settings = {
  allowDirectInteraction: true,
  allowDiscussion: true,
  allowPlanning: false,
  allowDelegation: false,
};
const version = (
  id: string,
  n: number,
  status: "draft" | "published" | "deprecated",
  facilitator: string,
  members: string[],
) => ({
  id,
  version: n,
  status,
  facilitator: { agentId: facilitator },
  members: members.map((agentId) => ({
    agentId,
    participation: "required" as const,
  })),
  settings,
});
const council = (
  id: string,
  name: string,
  latestVersionId: string | null,
  status: "active" | "archived" = "active",
) => ({
  id,
  key: name.toLowerCase(),
  name,
  description: `${name} council`,
  status,
  latestVersionId,
  createdAt: "2026-01-01T00:00:00Z",
});

const cards = councilCards(
  [
    council("c1", "Incident", "v2"),
    council("c2", "Discovery", null),
    council("c3", "Old", null, "archived"),
  ],
  new Map([
    [
      "c1",
      [
        version("v1", 1, "deprecated", "a9", []),
        version("v2", 2, "published", "a1", ["a2", "a3"]),
      ],
    ],
    [
      "c2",
      [
        version("v3", 1, "draft", "a1", ["a4"]),
        version("v4", 2, "draft", "a1", ["a2", "a4"]),
      ],
    ],
  ]),
  [
    { id: "a1", name: "Facilitator" },
    { id: "a2", name: "Investigator" },
    { id: "a3", name: "Communicator" },
  ],
);

describe("councilCards", () => {
  it("describes the published version, else the newest draft", () => {
    expect(cards.map((c) => [c.name, c.publication, c.version])).toEqual([
      ["Discovery", "draft", 2],
      ["Incident", "published", 2],
      ["Old", "none", null],
    ]);
    const incident = cards[1];
    expect(incident.facilitator).toEqual({ id: "a1", name: "Facilitator" });
    expect(incident.members.map((m) => m.name)).toEqual([
      "Investigator",
      "Communicator",
    ]);
    expect(incident.modes).toEqual(["direct", "facilitated", "discussion"]);
    expect(cards[0].members.map((m) => m.name)).toEqual([
      "Investigator",
      "Unknown agent",
    ]);
  });
});

describe("filterCouncils", () => {
  it("searches names, keys and agents, and filters by status", () => {
    expect(
      filterCouncils(cards, "communicator", "all").map((c) => c.id),
    ).toEqual(["c1"]);
    expect(filterCouncils(cards, "", "archived").map((c) => c.id)).toEqual([
      "c3",
    ]);
  });
});

describe("councilTotals", () => {
  it("counts the different agents in active councils", () => {
    expect(councilTotals(cards)).toEqual({
      total: 3,
      active: 2,
      published: 1,
      agents: 4,
    });
  });
});

describe("participants", () => {
  it("puts the facilitator first and describes each agent", () => {
    const result = participants(
      {
        facilitator: { agentId: "a1" },
        members: [
          {
            agentId: "a2",
            participation: "conditional",
            when: "an incident",
            role: "Investigates",
          },
          { agentId: "gone", participation: "optional" },
        ],
      },
      [
        {
          id: "a1",
          name: "Lead",
          description: "Leads",
          status: "active",
          latestVersionId: "v1",
        },
        {
          id: "a2",
          name: "Sleuth",
          description: "",
          status: "archived",
          latestVersionId: null,
        },
      ],
    );
    expect(
      result.map((p) => [
        p.name,
        p.facilitator,
        p.participation,
        p.agentStatus,
        p.agentPublished,
        p.when,
      ]),
    ).toEqual([
      ["Lead", true, null, "active", true, null],
      ["Sleuth", false, "conditional", "archived", false, "an incident"],
      ["Unknown agent", false, "optional", "missing", false, null],
    ]);
  });
});
