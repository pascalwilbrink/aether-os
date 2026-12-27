import { describe, expect, it } from "vitest";

import {
  capabilityAttention,
  capabilityTotals,
  missingToolServers,
  skillRows,
  toolServerRows,
  type AgentCapabilities,
} from "./capabilities";

const server = (
  id: string,
  name: string,
  auth: "none" | "header" | "task-token",
  credential: boolean = false,
) => ({
  id,
  name,
  description: "",
  url: `https://${name}.example/mcp`,
  auth: { type: auth, headerName: auth === "header" ? "X-Api-Key" : null },
  credential: credential
    ? { hint: "…abcd", updatedAt: "2026-12-01T00:00:00Z" }
    : null,
});

const agents: AgentCapabilities[] = [
  {
    id: "a1",
    name: "Builder",
    version: {
      tools: [
        { name: "github", enabled: true, tools: ["create_issue"] },
        { name: "seshat", enabled: true },
        { name: "gone", enabled: true },
      ],
      skills: [{ name: "testing", version: "1", enabled: true }],
    },
  },
  {
    id: "a2",
    name: "Reviewer",
    version: {
      tools: [{ name: "github", enabled: false }],
      skills: [
        { name: "testing", version: "3", enabled: true },
        { name: "old", version: "2", enabled: true },
      ],
    },
  },
];

const servers = toolServerRows(
  [server("s2", "seshat", "task-token"), server("s1", "github", "header")],
  agents,
);
const skills = skillRows(
  [
    {
      id: "k2",
      name: "old",
      description: "",
      status: "archived",
      latestVersion: 2,
    },
    {
      id: "k1",
      name: "testing",
      description: "",
      status: "active",
      latestVersion: 3,
    },
  ],
  agents,
);

describe("toolServerRows", () => {
  it("names who signs in how, the credential's state and the agents using it", () => {
    expect(
      servers.map((s) => [s.name, s.auth, s.credential, s.usedBy]),
    ).toEqual([
      [
        "github",
        "A credential in X-Api-Key",
        "missing",
        [{ id: "a1", name: "Builder", tools: ["create_issue"] }],
      ],
      [
        "seshat",
        "The task's own token",
        "not-needed",
        [{ id: "a1", name: "Builder", tools: null }],
      ],
    ]);
  });

  it("knows a header credential that's set", () => {
    expect(
      toolServerRows([server("s1", "x", "header", true)], [])[0],
    ).toMatchObject({
      credential: "set",
      hint: "…abcd",
    });
  });
});

describe("missingToolServers", () => {
  it("lists servers agents name that don't exist, ignoring disabled ones", () => {
    expect(missingToolServers(servers, agents)).toEqual([
      { name: "gone", agents: [{ id: "a1", name: "Builder" }] },
    ]);
  });
});

describe("skillRows", () => {
  it("puts active skills first and marks pins behind the latest", () => {
    expect(
      skills.map((s) => [
        s.name,
        s.usedBy.map((u) => [u.name, u.version, u.behind]),
      ]),
    ).toEqual([
      [
        "testing",
        [
          ["Builder", "1", true],
          ["Reviewer", "3", false],
        ],
      ],
      ["old", [["Reviewer", "2", false]]],
    ]);
  });
});

describe("capabilityAttention and totals", () => {
  it("says what needs looking at", () => {
    expect(
      capabilityAttention(
        servers,
        missingToolServers(servers, agents),
        skills,
      ).map((a) => a.text),
    ).toEqual([
      "github needs a credential: its tools fail for Builder.",
      "Builder names a tool server gone that no longer exists.",
      "old is archived, but Reviewer still pins it.",
    ]);
  });

  it("counts", () => {
    expect(capabilityTotals(servers, skills)).toEqual({
      toolServers: 2,
      skills: 1,
      agentsWithTools: 1,
      behind: 1,
    });
  });
});
