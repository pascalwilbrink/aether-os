import { describe, expect, it } from "vitest";

import {
  executionAttention,
  executions,
  uniqueTasks,
  type ExecutionNames,
} from "./executions";

const now = new Date("2026-12-24T12:00:00Z");

const names: ExecutionNames = {
  projects: new Map([["p1", "Billing"]]),
  agents: new Map([["a1", "Maintainer"]]),
  principals: new Map([["u1", "Dana Reyes"]]),
  workflows: new Map([["w1", { name: "Release", projectId: "p1" }]]),
};

type Status = Parameters<typeof executions>[0][number]["status"];

const task = (
  id: string,
  status: Status,
  extra: {
    parent?: string;
    updatedAt?: string;
    finishedAt?: string | null;
    reason?: "policy_denied" | "timeout";
    pausedFor?: "project";
    createdAt?: string;
  } = {},
) => ({
  id,
  projectId: "p1",
  parentTaskId: extra.parent ?? null,
  topLevelTaskId: extra.parent ?? id,
  title: `Task ${id}`,
  agentId: "a1",
  requestedBy: "u1",
  status,
  pausedFor: extra.pausedFor ?? null,
  failureReason: extra.reason ?? null,
  attempt: 1,
  workContext: null,
  createdAt: extra.createdAt ?? "2026-12-20T00:00:00Z",
  updatedAt: extra.updatedAt ?? "2026-12-24T10:00:00Z",
  finishedAt: extra.finishedAt ?? null,
});

const tasks = [
  task("t1", "running", { createdAt: "2026-12-23T00:00:00Z" }),
  task("t2", "waiting", { createdAt: "2026-12-22T00:00:00Z" }),
  task("t2a", "running", { parent: "t2" }),
  task("t2b", "awaiting_review", {
    parent: "t2",
    updatedAt: "2026-12-24T09:00:00Z",
  }),
  task("t3", "awaiting_review", { updatedAt: "2026-12-20T00:00:00Z" }),
  task("t4", "paused", {
    pausedFor: "project",
    updatedAt: "2026-12-23T00:00:00Z",
  }),
  task("t5", "failed", {
    reason: "policy_denied",
    finishedAt: "2026-12-23T00:00:00Z",
  }),
  task("t6", "failed", {
    reason: "policy_denied",
    finishedAt: "2026-12-22T00:00:00Z",
  }),
  task("t7", "failed", {
    reason: "timeout",
    finishedAt: "2026-12-01T00:00:00Z",
  }),
  task("t8", "succeeded", { finishedAt: "2026-12-23T00:00:00Z" }),
  task("t9", "failed", {
    parent: "t2",
    reason: "timeout",
    finishedAt: "2026-12-23T00:00:00Z",
  }),
];

const runs = [
  {
    id: "r1",
    workflowId: "w1",
    workflowVersionNumber: 2,
    automationId: "auto",
    status: "running" as const,
    currentStep: "review",
    createdAt: "2026-12-21T00:00:00Z",
    updatedAt: "2026-12-21T00:00:00Z",
  },
  {
    ...{
      id: "r2",
      workflowId: "w1",
      workflowVersionNumber: 2,
      automationId: null,
    },
    status: "succeeded" as const,
    currentStep: null,
    createdAt: "2026-12-21T00:00:00Z",
    updatedAt: "2026-12-21T00:00:00Z",
  },
];

const found = executions(tasks, runs, names, now);

describe("uniqueTasks", () => {
  it("counts a task loaded twice once", () => {
    expect(
      uniqueTasks([[tasks[0], tasks[1]], [tasks[0]]]).map((t) => t.id),
    ).toEqual(["t1", "t2"]);
  });
});

describe("executions", () => {
  it("lists what waits on a person, subtasks too, longest waiting first", () => {
    expect(found.needsPerson.map((t) => [t.id, t.subtask])).toEqual([
      ["t3", false],
      ["t4", false],
      ["t2b", true],
    ]);
    expect(found.needsPerson[1].pausedFor).toBe("the project's monthly budget");
  });

  it("lists top-level tasks going on with their subtasks going on", () => {
    expect(found.going.map((t) => [t.id, t.activeSubtasks])).toEqual([
      ["t2", 1],
      ["t1", 0],
    ]);
    expect(found.going[0]).toMatchObject({
      agent: "Maintainer",
      startedBy: "Dana Reyes",
      project: { name: "Billing" },
    });
  });

  it("lists running workflow runs and the week's failures and successes", () => {
    expect(found.runs).toEqual([
      expect.objectContaining({
        id: "r1",
        workflow: "Release",
        step: "review",
        byAutomation: true,
        project: { id: "p1", name: "Billing" },
      }),
    ]);
    expect(found.failed.map((t) => t.id)).toEqual(["t5", "t6"]);
    expect(found.failed[0].failure).toBe("policy denied it");
    expect(found.succeededThisWeek).toBe(1);
  });
});

describe("executionAttention", () => {
  it("names old reviews, paused budgets and the week's failures by reason", () => {
    expect(executionAttention(found, now).map((a) => a.text)).toEqual([
      "1 task has waited two days or more for someone to review the result.",
      "1 task paused because the project's monthly budget ran out; they go on when it has room again.",
      "2 tasks failed in the last week because policy denied it.",
    ]);
  });
});
