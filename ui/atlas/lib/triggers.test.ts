import { describe, expect, it } from "vitest";

import {
  actionSummary,
  triggerAttention,
  triggerGroups,
  triggerRows,
  triggerSummary,
  triggerTotals,
  type Names,
} from "./triggers";

const now = new Date("2026-12-24T12:00:00Z");

const names: Names = {
  projects: new Map([
    ["p1", "Billing"],
    ["p2", "Support"],
  ]),
  agents: new Map([["a1", "Maintainer"]]),
  workflows: new Map([
    ["w1", { name: "Release", published: true }],
    ["w2", { name: "Triage", published: false }],
  ]),
  serviceAccounts: new Map([
    ["sa1", "Nightly build"],
    ["sa2", "Shared bot"],
  ]),
};

const automation = (
  id: string,
  name: string,
  projectId: string,
  trigger: Record<string, unknown> & { type: never },
  action: Record<string, unknown>,
  extra: {
    status?: "active" | "paused" | "archived";
    own?: boolean;
    nextFireAt?: string;
  } = {},
) => ({
  id,
  projectId,
  name,
  description: "",
  status: extra.status ?? ("active" as const),
  trigger,
  action,
  nextFireAt: extra.nextFireAt ?? null,
  ownServiceAccount: extra.own ?? true,
  updatedAt: "2026-12-01T00:00:00Z",
});

const t = (fields: Record<string, unknown>) =>
  fields as Record<string, unknown> & { type: never };

const run = (
  id: string,
  status: "requested" | "created" | "skipped" | "rejected",
  createdAt: string,
) => ({
  id,
  status,
  taskId: status === "created" ? `task-${id}` : null,
  workflowRunId: null,
  rejection:
    status === "rejected"
      ? {
          code: "AGENT_NOT_PUBLISHED",
          message: "the agent has no published version",
        }
      : null,
  createdAt,
});

const rows = triggerRows(
  [
    automation(
      "x1",
      "Nightly",
      "p1",
      t({ type: "schedule", cron: "0 2 * * *", timezone: "Europe/Amsterdam" }),
      {
        task: { agentId: "a1", title: "Build" },
        serviceAccountId: "sa1",
        maxActiveTasks: 1,
      },
      { nextFireAt: "2026-12-25T01:00:00Z" },
    ),
    automation(
      "x2",
      "Issues",
      "p2",
      t({
        type: "github.issue",
        event: "github.issue.labeled",
        label: "agent",
      }),
      { workflow: { workflowId: "w2" }, serviceAccountId: "sa2" },
      { own: false },
    ),
    automation(
      "x3",
      "Old",
      "p1",
      t({
        type: "event",
        event: "ergon.work-item.status-changed",
        when: { all: [] },
      }),
      { template: { templateId: "tpl" } },
      { status: "archived" },
    ),
    automation(
      "x4",
      "Assigned",
      "p1",
      t({ type: "ergon.work-assigned" }),
      {},
      { status: "paused" },
    ),
  ],
  new Map([
    [
      "x1",
      [
        run("r3", "rejected", "2026-12-23T00:00:00Z"),
        run("r2", "created", "2026-12-22T00:00:00Z"),
        run("r1", "created", "2026-12-01T00:00:00Z"),
      ],
    ],
  ]),
  names,
  now,
);

describe("triggerSummary and actionSummary", () => {
  it("say what fires it and what it starts", () => {
    expect(
      triggerSummary(
        t({
          type: "hephaestus.task",
          outcomes: ["failed", "paused"],
          agentId: "a1",
        }),
        names,
      ),
    ).toBe("A task failed or paused (Maintainer)");
    expect(
      triggerSummary(
        t({ type: "github.issue", event: "github.issue.opened", label: "bug" }),
        names,
      ),
    ).toBe('An issue opened, labelled "bug"');
    expect(
      triggerSummary(t({ type: "ergon.work-assigned", agentId: "a1" }), names),
    ).toBe("Work assigned to Maintainer");
    expect(
      actionSummary({}, t({ type: "ergon.work-assigned" }), names).text,
    ).toBe("The work item's task, for the assigned agent");
    expect(
      actionSummary(
        { template: { templateId: "x", version: 3 } },
        t({ type: "schedule" }),
        names,
      ).text,
    ).toBe("A task from a template (version 3)");
  });
});

describe("triggerRows", () => {
  it("sorts active, paused, then archived, each by project and name", () => {
    expect(rows.map((r) => r.name)).toEqual([
      "Nightly",
      "Issues",
      "Assigned",
      "Old",
    ]);
  });

  it("reads each automation's trigger, action, account and runs", () => {
    const [nightly, issues] = rows;
    expect(nightly).toMatchObject({
      trigger: "0 2 * * * (Europe/Amsterdam)",
      action: { text: "A task for Maintainer: Build", workflowId: null },
      runsAs: { name: "Nightly build", own: true },
      maxActiveTasks: 1,
      nextFireAt: "2026-12-25T01:00:00Z",
      lastRun: { id: "r3", status: "rejected" },
      week: { started: 1, rejected: 1, skipped: 0 },
      latestRejection: { code: "AGENT_NOT_PUBLISHED" },
    });
    expect(issues).toMatchObject({
      trigger: 'An issue labelled "agent"',
      action: { text: "The workflow Triage", workflowId: "w2" },
      workflowPublished: false,
      runsAs: { name: "Shared bot", own: false },
      lastRun: null,
    });
  });
});

describe("triggerGroups", () => {
  it("groups by kind in the catalogue's order", () => {
    expect(triggerGroups(rows).map((g) => g.label)).toEqual([
      "Schedules",
      "GitHub issues",
      "Work assigned to an agent",
      "Platform events",
    ]);
  });
});

describe("triggerAttention and triggerTotals", () => {
  it("lists refused runs, unpublished workflows and shared accounts of active automations", () => {
    expect(triggerAttention(rows).map((a) => a.key)).toEqual([
      "rejected:x1",
      "workflow:x2",
      "shared:x2",
    ]);
  });

  it("totals them", () => {
    expect(triggerTotals(rows)).toEqual({
      active: 2,
      paused: 1,
      startedThisWeek: 1,
      refusedThisWeek: 1,
    });
  });
});
