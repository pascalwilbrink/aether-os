import { describe, expect, it } from "vitest";

import {
  agentSuiteResults,
  dollars,
  evaluationRows,
  evaluationTotals,
  evaluatorRows,
  percent,
  suiteRows,
} from "./evaluations";

describe("evaluatorRows", () => {
  it("shows the published version's judge, active ones first", () => {
    const rows = evaluatorRows(
      [
        {
          id: "e2",
          name: "Old",
          description: "",
          status: "archived",
          publishedVersionId: null,
        },
        {
          id: "e1",
          name: "Clarity",
          description: "",
          status: "active",
          publishedVersionId: "v1",
        },
      ],
      new Map([
        [
          "e1",
          [
            {
              id: "v1",
              version: 1,
              status: "published" as const,
              model: { provider: "anthropic", model: "judge" },
              passThreshold: 0.7,
            },
            {
              id: "v2",
              version: 2,
              status: "draft" as const,
              model: { provider: "anthropic", model: "judge" },
              passThreshold: 0.8,
            },
          ],
        ],
      ]),
    );
    expect(rows.map((r) => [r.name, r.published, r.draft])).toEqual([
      [
        "Clarity",
        { version: 1, model: "anthropic/judge", passThreshold: 0.7 },
        2,
      ],
      ["Old", null, null],
    ]);
  });
});

const evaluation = (
  id: string,
  createdAt: string,
  status: "running" | "completed" | "cancelled",
  passRate: number | null,
  extra: {
    agentId?: string;
    suiteId?: string;
    costUsd?: string | null;
    cost?: boolean;
  } = {},
) => ({
  id,
  projectId: "p1",
  suiteId: extra.suiteId ?? "s1",
  suiteVersion: 2,
  agentId: extra.agentId ?? "a1",
  status,
  summary: { results: 4, passRate },
  repetitions: 1,
  createdAt,
  completedAt: null,
  costUsd: extra.costUsd === undefined ? "0.50" : extra.costUsd,
  maxCostUsd: null,
  cancellation: extra.cost ? { reason: "cost_limit" } : null,
});

const names = {
  projects: new Map([["p1", "Website"]]),
  suites: new Map([["s1", "Onboarding"]]),
  agents: new Map([["a1", "Builder"]]),
};

const rows = evaluationRows(
  [
    evaluation("x1", "2026-12-01T00:00:00Z", "completed", 0.5),
    evaluation("x2", "2026-12-20T00:00:00Z", "completed", 0.75),
    evaluation("x3", "2026-12-23T00:00:00Z", "running", null, {
      costUsd: null,
    }),
    evaluation("x4", "2026-10-01T00:00:00Z", "cancelled", null, { cost: true }),
  ],
  names,
);

describe("evaluationRows", () => {
  it("names the project, suite and agent, newest first", () => {
    expect(
      rows.map((r) => [
        r.id,
        r.project.name,
        r.suite,
        r.agent.name,
        r.costUsd,
        r.stoppedByCost,
      ]),
    ).toEqual([
      ["x3", "Website", "Onboarding", "Builder", null, false],
      ["x2", "Website", "Onboarding", "Builder", 0.5, false],
      ["x1", "Website", "Onboarding", "Builder", 0.5, false],
      ["x4", "Website", "Onboarding", "Builder", 0.5, true],
    ]);
  });
});

describe("evaluationTotals", () => {
  it("counts the last 30 days", () => {
    expect(evaluationTotals(rows, new Date("2026-12-24T00:00:00Z"))).toEqual({
      running: 1,
      completed30d: 2,
      meanPassRate: 0.625,
      cost30d: 1,
    });
  });
});

describe("agentSuiteResults", () => {
  it("keeps each agent's best pass rate per suite", () => {
    expect(agentSuiteResults(rows)).toEqual([
      { agent: "Builder", suite: "Onboarding", passRate: 0.75, runs: 2 },
    ]);
  });
});

describe("suiteRows", () => {
  it("counts cases and evaluations", () => {
    expect(
      suiteRows(
        [
          {
            id: "s1",
            name: "Onboarding",
            description: "",
            status: "active",
            latestVersion: 2,
          },
        ],
        new Map([["s1", 5]]),
        rows,
      ).map((s) => [s.name, s.cases, s.evaluations]),
    ).toEqual([["Onboarding", 5, 4]]);
  });
});

describe("formatting", () => {
  it("writes rates and dollars", () => {
    expect([
      percent(0.834),
      percent(null),
      dollars(1.5),
      dollars(0.0012),
      dollars(null),
    ]).toEqual(["83%", "—", "$1.50", "$0.0012", "—"]);
  });
});
