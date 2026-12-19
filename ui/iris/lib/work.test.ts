import { describe, expect, it } from "vitest";

import {
  activitySentence,
  assigneeKindLabel,
  assigneeName,
  assigneeOf,
  assignmentOf,
  isOpen,
  dependencyOf,
  dependencySides,
  executionSummary,
  newWorkItemOf,
  workActions,
  workFieldsOf,
  workItemPath,
  workItemUpdateOf,
  workPath,
  type WorkDependency,
  type WorkItem,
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
    expect(assigneeOf(`team:${AGENT}`)).toEqual({ kind: "team", id: AGENT });
    expect(assigneeOf(`council:${AGENT}`)).toEqual({
      kind: "council",
      id: AGENT,
    });
    expect(assigneeOf(`user:${AGENT}`)).toBeNull();
    expect(assigneeOf("")).toBeNull();
  });

  it("names them, or says what they are", () => {
    const names = new Map([[`person:${PERSON}`, "Ada"]]);
    expect(assigneeName({ kind: "person", id: PERSON }, names)).toBe("Ada");
    expect(assigneeName({ kind: "agent", id: AGENT }, names)).toBe("An agent");
    expect(assigneeName({ kind: "council", id: AGENT }, names)).toBe(
      "A council",
    );
    expect(assigneeKindLabel("team")).toBe("team");
    expect(assigneeKindLabel("agent")).toBe("agent");
  });

  it("builds an assignment", () => {
    expect(
      assignmentOf({ assignee: `person:${PERSON}`, role: "reviewer" }),
    ).toEqual({
      request: { assignee: { kind: "person", id: PERSON }, role: "reviewer" },
    });
    expect(assignmentOf({ assignee: "", role: "responsible" })).toEqual({
      error: "Choose a person, a team, an agent or a council.",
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
        criteria: JSON.stringify([
          { description: "Signing in works", type: "manual" },
          {
            key: "AC-2",
            description: "The tests pass",
            type: "command",
            command: "composer test",
          },
          { description: "It reads well", type: "manual" },
        ]),
        needsReview: "on",
        dueAt: "2026-12-24",
      },
      { projectId: PROJECT, departmentId: null },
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
        acceptanceCriteria: [
          { key: "AC-1", description: "Signing in works" },
          {
            key: "AC-2",
            description: "The tests pass",
            check: { type: "command", command: "composer test" },
          },
          { key: "AC-3", description: "It reads well" },
        ],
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
    expect(
      newWorkItemOf({ title: "X" }, { projectId: PROJECT, departmentId: null }),
    ).toMatchObject({
      request: { status: "backlog", type: "task", priority: "medium" },
    });
  });

  it("says what's wrong", () => {
    expect(
      newWorkItemOf({ title: "" }, { projectId: PROJECT, departmentId: null }),
    ).toEqual({
      error: "Give the work a title.",
    });
    expect(
      newWorkItemOf(
        { title: "X", type: "epic" },
        { projectId: PROJECT, departmentId: null },
      ),
    ).toEqual({
      error: "Choose what kind of work it is.",
    });
    expect(
      newWorkItemOf(
        { title: "X", requirements: "A: x\nA: y" },
        { projectId: PROJECT, departmentId: null },
      ),
    ).toEqual({ error: "The key A is used twice." });
  });
});

describe("newWorkItemOf, outside a project and as a child", () => {
  it("names no project, or the parent", () => {
    expect(
      newWorkItemOf({ title: "X" }, { projectId: null, departmentId: null }),
    ).toMatchObject({ request: { projectId: null } });
    const child = newWorkItemOf(
      { title: "X" },
      { projectId: PROJECT, departmentId: null, parentId: PERSON },
    );
    expect(child).toMatchObject({ request: { parentId: PERSON } });
    expect(
      "request" in
        newWorkItemOf(
          { title: "X" },
          { projectId: null, departmentId: null },
        ) &&
        "parentId" in
          (
            newWorkItemOf(
              { title: "X" },
              { projectId: null, departmentId: null },
            ) as {
              request: object;
            }
          ).request,
    ).toBe(false);
  });
});

describe("paths", () => {
  it("follows the scope", () => {
    expect(workPath({ organizationId: "o", projectId: "p" })).toBe(
      "/orgs/o/projects/p/work",
    );
    expect(workPath({ organizationId: "o", projectId: null })).toBe(
      "/orgs/o/work",
    );
    expect(
      workItemPath({ organizationId: "o", projectId: null, id: "w" }),
    ).toBe("/orgs/o/work/w");
  });
});

const ITEM = {
  id: AGENT,
  title: "Fix login",
  type: "bug",
  priority: "high",
  dueAt: "2026-12-24T15:30:00.000Z",
  description: "It fails.",
  expectedOutcome: null,
  requirements: [{ key: "AUTH", description: "use Pistis" }],
  constraints: [],
  acceptanceCriteria: [
    { key: "AC-1", description: "Signing in works" },
    {
      key: "TESTS",
      description: "The tests pass",
      check: { type: "command", command: "composer test" },
    },
  ],
  needsReview: true,
  departmentId: PERSON,
  teamId: null,
} as unknown as WorkItem;

describe("workFieldsOf and workItemUpdateOf", () => {
  it("round-trips a work item's content, keeping its department and due time", () => {
    const fields = workFieldsOf(ITEM);
    expect(fields).toMatchObject({
      dueAt: "2026-12-24",
      requirements: "AUTH: use Pistis",
      needsReview: "on",
      expectedOutcome: "",
    });
    expect(workItemUpdateOf(fields, ITEM)).toEqual({
      request: {
        type: "bug",
        title: "Fix login",
        description: "It fails.",
        priority: "high",
        needsReview: true,
        requirements: ITEM.requirements,
        constraints: [],
        acceptanceCriteria: ITEM.acceptanceCriteria,
        expectedOutcome: null,
        dueAt: "2026-12-24T15:30:00.000Z",
        departmentId: PERSON,
        teamId: null,
      },
    });
  });

  it("changes the due date and clears it", () => {
    const fields = workFieldsOf(ITEM);
    const moved = workItemUpdateOf({ ...fields, dueAt: "2026-12-31" }, ITEM);
    expect(
      "request" in moved && moved.request.dueAt?.startsWith("2026-12-31"),
    ).toBe(true);
    expect(workItemUpdateOf({ ...fields, dueAt: "" }, ITEM)).toMatchObject({
      request: { dueAt: null },
    });
    expect(workItemUpdateOf({ ...fields, title: " " }, ITEM)).toEqual({
      error: "Give the work a title.",
    });
  });
});

describe("dependencyOf", () => {
  const SELF = PROJECT;
  it("turns the relation into an edge", () => {
    expect(dependencyOf({ relation: "blocks", other: AGENT }, SELF)).toEqual({
      request: { kind: "blocks", fromWorkItemId: SELF, toWorkItemId: AGENT },
    });
    expect(
      dependencyOf({ relation: "blocked_by", other: AGENT }, SELF),
    ).toEqual({
      request: { kind: "blocks", fromWorkItemId: AGENT, toWorkItemId: SELF },
    });
    expect(
      dependencyOf({ relation: "relates_to", other: AGENT }, SELF),
    ).toEqual({
      request: {
        kind: "relates_to",
        fromWorkItemId: SELF,
        toWorkItemId: AGENT,
      },
    });
  });

  it("says what's wrong", () => {
    expect(dependencyOf({ relation: "blocks", other: "" }, SELF)).toEqual({
      error: "Choose a work item.",
    });
    expect(dependencyOf({ relation: "blocks", other: SELF }, SELF)).toEqual({
      error: "Work can't depend on itself.",
    });
    expect(dependencyOf({ relation: "parent", other: AGENT }, SELF)).toEqual({
      error: "Choose how they're related.",
    });
  });
});

describe("dependencySides", () => {
  it("sorts the edges from the work item's side", () => {
    const edge = (
      kind: WorkDependency["kind"],
      from: string,
      to: string,
    ): WorkDependency =>
      ({
        id: `${from}-${to}`,
        kind,
        fromWorkItemId: from,
        toWorkItemId: to,
      }) as WorkDependency;
    const sides = dependencySides(
      [
        edge("blocks", PROJECT, AGENT),
        edge("blocks", PERSON, PROJECT),
        edge("relates_to", PERSON, PROJECT),
      ],
      PROJECT,
    );
    expect(sides.blocks.map((side) => side.otherId)).toEqual([AGENT]);
    expect(sides.blockedBy.map((side) => side.otherId)).toEqual([PERSON]);
    expect(sides.relatesTo.map((side) => side.otherId)).toEqual([PERSON]);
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
    expect(
      activitySentence(
        {
          kind: "execution_finished",
          details: { executor: "workflow", status: "succeeded" },
        },
        names,
      ),
    ).toBe("A workflow run finished: succeeded.");
    expect(
      activitySentence({ kind: "comment_edited", details: {} }, names),
    ).toBe("Edited a comment.");
    expect(
      activitySentence(
        {
          kind: "artifact_linked",
          details: { title: "acme/app#12", role: "deliverable" },
        },
        names,
      ),
    ).toBe("Linked acme/app#12 (deliverable).");
    expect(
      activitySentence(
        {
          kind: "handoff_requested",
          details: {
            kind: "review",
            to: { kind: "agent", id: AGENT },
            reason: "Check it",
          },
        },
        names,
      ),
    ).toBe("Asked Coder to review it: Check it");
    expect(
      activitySentence(
        {
          kind: "handoff_resolved",
          details: {
            kind: "takeover",
            to: { kind: "agent", id: AGENT },
            status: "declined",
            reason: null,
          },
        },
        names,
      ),
    ).toBe("Declined the request for Coder to take it over.");
  });
});

describe("executionSummary", () => {
  const names = new Map([[`agent:${AGENT}`, "Coder"]]);
  it("links a project's task, and names a workflow run", () => {
    expect(
      executionSummary(
        { executor: "agent", taskId: PERSON, agentId: AGENT },
        names,
        "/p",
      ),
    ).toEqual({ label: "Task by Coder", href: `/p/tasks/${PERSON}` });
    expect(
      executionSummary(
        { executor: "agent", taskId: PERSON, agentId: AGENT },
        names,
        null,
      ).href,
    ).toBeNull();
    expect(
      executionSummary(
        { executor: "workflow", taskId: null, agentId: null },
        names,
        "/p",
      ),
    ).toEqual({ label: "Workflow run", href: null });
  });
});
