import { describe, expect, it } from "vitest";

import {
  activitySentence,
  assigneeName,
  assigneeOf,
  assignmentOf,
  isOpen,
  newWorkItemOf,
  workActions,
} from "./work";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const PERSON = "22222222-2222-4222-8222-222222222222";
const AGENT = "33333333-3333-4333-8333-333333333333";

describe("workActions", () => {
  it("follows the lifecycle", () => {
    expect(workActions({ status: "backlog", needsReview: false })).toEqual([
      "plan",
      "cancel",
    ]);
    expect(workActions({ status: "todo", needsReview: false })).toContain(
      "start",
    );
    expect(workActions({ status: "in_review", needsReview: true })).toEqual([
      "approve",
      "request_changes",
      "cancel",
    ]);
    expect(workActions({ status: "done", needsReview: false })).toEqual([
      "reopen",
    ]);
  });

  it("offers complete only without review", () => {
    expect(
      workActions({ status: "in_progress", needsReview: false }),
    ).toContain("complete");
    expect(
      workActions({ status: "in_progress", needsReview: true }),
    ).not.toContain("complete");
  });

  it("knows open work", () => {
    expect(isOpen({ status: "in_review" })).toBe(true);
    expect(isOpen({ status: "cancelled" })).toBe(false);
  });
});

describe("assignees", () => {
  it("reads a form's value", () => {
    expect(assigneeOf(`agent:${AGENT}`)).toEqual({ kind: "agent", id: AGENT });
    expect(assigneeOf(`team:${AGENT}`)).toBeNull();
    expect(assigneeOf("")).toBeNull();
  });

  it("names them, or says what they are", () => {
    const names = new Map([[`person:${PERSON}`, "Ada"]]);
    expect(assigneeName({ kind: "person", id: PERSON }, names)).toBe("Ada");
    expect(assigneeName({ kind: "agent", id: AGENT }, names)).toBe("An agent");
  });

  it("builds an assignment", () => {
    expect(
      assignmentOf({ assignee: `person:${PERSON}`, role: "reviewer" }),
    ).toEqual({
      request: { assignee: { kind: "person", id: PERSON }, role: "reviewer" },
    });
    expect(assignmentOf({ assignee: "", role: "responsible" })).toEqual({
      error: "Choose a person or an agent.",
    });
    expect(assignmentOf({ assignee: `agent:${AGENT}`, role: "owner" })).toEqual(
      { error: "Choose a role." },
    );
  });
});

describe("newWorkItemOf", () => {
  it("builds the request with the brief", () => {
    const result = newWorkItemOf(
      {
        title: " Fix login ",
        type: "bug",
        priority: "high",
        status: "todo",
        description: "It fails.",
        requirements: "Keep sessions\nAUTH: use Pistis",
        acceptanceCriteria: "- Signing in works",
        needsReview: "on",
        dueAt: "2026-12-24",
      },
      PROJECT,
      null,
    );
    expect(result).toMatchObject({
      request: {
        projectId: PROJECT,
        departmentId: null,
        status: "todo",
        type: "bug",
        title: "Fix login",
        priority: "high",
        needsReview: true,
        requirements: [
          { key: "REQ-1", description: "Keep sessions" },
          { key: "AUTH", description: "use Pistis" },
        ],
        acceptanceCriteria: [{ key: "AC-1", description: "Signing in works" }],
        constraints: [],
        expectedOutcome: null,
        source: { kind: "person" },
      },
    });
    expect(
      "request" in result && result.request.dueAt?.startsWith("2026-12-24"),
    ).toBe(true);
  });

  it("starts in the backlog with defaults", () => {
    expect(newWorkItemOf({ title: "X" }, PROJECT, null)).toMatchObject({
      request: { status: "backlog", type: "task", priority: "medium" },
    });
  });

  it("says what's wrong", () => {
    expect(newWorkItemOf({ title: "" }, PROJECT, null)).toEqual({
      error: "Give the work a title.",
    });
    expect(newWorkItemOf({ title: "X", type: "epic" }, PROJECT, null)).toEqual({
      error: "Choose what kind of work it is.",
    });
    expect(
      newWorkItemOf({ title: "X", requirements: "A: x\nA: y" }, PROJECT, null),
    ).toEqual({ error: "The key A is used twice." });
  });
});

describe("activitySentence", () => {
  const names = new Map([[`agent:${AGENT}`, "Coder"]]);
  it("says what happened", () => {
    expect(
      activitySentence(
        {
          kind: "status_changed",
          details: { from: "todo", to: "in_progress", action: "start" },
        },
        names,
      ),
    ).toBe("To do → In progress.");
    expect(
      activitySentence(
        {
          kind: "assignment_started",
          details: {
            assignee: { kind: "agent", id: AGENT },
            role: "responsible",
          },
        },
        names,
      ),
    ).toBe("Coder made responsible.");
    expect(
      activitySentence(
        {
          kind: "execution_finished",
          details: { status: "failed", failureReason: "timeout" },
        },
        names,
      ),
    ).toBe("An agent's task finished: failed (timeout).");
  });
});
