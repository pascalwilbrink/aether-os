import { describe, expect, it } from "vitest";

import {
  approvalsWaiting,
  stepSummary,
  workflowAttention,
  workflowRows,
  workflowState,
  workflowTotals,
  type WorkflowData,
} from "./workflows";

const now = new Date("2026-12-24T12:00:00Z");

const workflow = (
  id: string,
  name: string,
  projectId: string,
  publishedVersionId: string | null,
  status: "active" | "archived" = "active",
) => ({
  id,
  projectId,
  name,
  description: "",
  status,
  publishedVersionId,
  updatedAt: "2026-12-01T00:00:00Z",
});

const definition = {
  start: "build",
  steps: {
    build: { type: "task" as const },
    review: { type: "approval" as const },
    fix: { type: "task" as const },
    done: { type: "end" as const },
  },
};

const version = (
  id: string,
  number: number,
  status: "draft" | "published" | "deprecated",
) => ({
  id,
  number,
  status,
  definition,
  publishedAt: status === "draft" ? null : "2026-12-01T00:00:00Z",
});

const run = (
  id: string,
  status: "running" | "succeeded" | "failed" | "cancelled",
  extra: {
    at?: string;
    step?: string | null;
    versionId?: string;
    automation?: boolean;
  } = {},
) => ({
  id,
  workflowVersionId: extra.versionId ?? "v2",
  workflowVersionNumber: 2,
  automationId: extra.automation ? "auto-1" : null,
  workItemId: null,
  status,
  currentStep: status === "running" ? (extra.step ?? "review") : null,
  failure:
    status === "failed"
      ? { code: "STEP_FAILED", message: "build failed", stepKey: "build" }
      : null,
  createdAt: extra.at ?? "2026-12-20T00:00:00Z",
  updatedAt: extra.at ?? "2026-12-20T00:00:00Z",
  endedAt: status === "running" ? null : (extra.at ?? "2026-12-20T00:00:00Z"),
});

const data: [string, WorkflowData][] = [
  [
    "w1",
    {
      versions: [
        version("v3", 3, "draft"),
        version("v2", 2, "published"),
        version("v1", 1, "deprecated"),
      ],
      recent: [
        run("r3", "failed", { at: "2026-12-23T00:00:00Z", automation: true }),
        run("r2", "failed", { at: "2026-12-01T00:00:00Z" }),
        run("r1", "succeeded"),
      ],
      running: [
        run("r4", "running", { at: "2026-12-21T00:00:00Z" }),
        run("r5", "running", { at: "2026-12-24T11:00:00Z", step: "build" }),
        run("r6", "running", { versionId: "gone", step: "review" }),
      ],
    },
  ],
  ["w2", { versions: [version("v9", 1, "draft")], recent: [], running: [] }],
];

const rows = workflowRows(
  [
    workflow("w3", "Old", "p1", null, "archived"),
    workflow("w2", "Triage", "p2", null),
    workflow("w1", "Release", "p1", "v2"),
  ],
  new Map(data),
  new Map([
    ["p1", "Billing"],
    ["p2", "Support"],
  ]),
  now,
);

describe("workflowRows", () => {
  it("sorts active workflows by project and name, archived last", () => {
    expect(rows.map((r) => r.name)).toEqual(["Release", "Triage", "Old"]);
  });

  it("reads the published version's steps, the newest draft and the runs", () => {
    const [release] = rows;
    expect(release.published).toEqual({
      number: 2,
      steps: 4,
      stepTypes: [
        ["task", 2],
        ["approval", 1],
        ["end", 1],
      ],
      publishedAt: "2026-12-01T00:00:00Z",
    });
    expect(release.draft).toBe(3);
    expect(release.lastRun).toEqual({
      id: "r3",
      status: "failed",
      at: "2026-12-23T00:00:00Z",
      failure: "build failed",
    });
    expect(release.failedLately).toBe(1);
    expect(release.startedByAutomations).toBe(true);
    expect(release.running.map((r) => [r.id, r.stepType])).toEqual([
      ["r4", "approval"],
      ["r5", "task"],
      ["r6", null],
    ]);
  });

  it("leaves a workflow without data empty", () => {
    const old = rows[2];
    expect(old).toMatchObject({
      published: null,
      draft: null,
      running: [],
      lastRun: null,
    });
  });
});

describe("stepSummary", () => {
  it("counts the steps in words", () => {
    expect(stepSummary(rows[0].published!.stepTypes)).toBe(
      "2 tasks, 1 approval, 1 end",
    );
  });
});

describe("workflowState", () => {
  it("says whether something is published", () => {
    expect(rows.map((r) => workflowState(r).label)).toEqual([
      "Version 2 published",
      "Nothing published",
      "Archived",
    ]);
  });
});

describe("approvalsWaiting and workflowAttention", () => {
  it("lists approvals longest first and what needs attention", () => {
    expect(approvalsWaiting(rows).map(({ run }) => run.id)).toEqual(["r4"]);
    expect(workflowAttention(rows, now).map((a) => a.text)).toEqual([
      'A run of Release (Billing) has waited 3 days for an approval at "review".',
      "Release (Billing): 1 run failed in the last week.",
      "Triage (Support) has nothing published, so automations can't start it: version 1 is a draft.",
    ]);
  });

  it("totals the active workflows and runs", () => {
    expect(workflowTotals(rows)).toEqual({
      workflows: 2,
      published: 1,
      running: 3,
      approvals: 1,
    });
  });
});
