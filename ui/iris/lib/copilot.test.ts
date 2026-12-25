import { describe, expect, it } from "vitest";

import {
  copilotAgentOf,
  copilotHref,
  copilotMemoryOf,
  knowledgeDraftOf,
  taskDraftHref,
  taskDraftParam,
  copilotReviewOf,
  copilotTaskActionOf,
  taskPageContext,
  copilotHomeKey,
  copilotHomeOf,
  copilotOrganizationHref,
  isProjectPath,
} from "./copilot";

const project = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  projectId: "22222222-2222-4222-8222-222222222222",
};
const base = `/orgs/${project.organizationId}/projects/${project.projectId}`;
const id = "33333333-3333-4333-8333-333333333333";

describe("what the browser remembers", () => {
  it("reads the agent and session, and nothing from what it can't read", () => {
    expect(copilotMemoryOf('{"agentId":"a","sessionId":"s"}')).toEqual({
      agentId: "a",
      sessionId: "s",
    });
    expect(copilotMemoryOf('{"agentId":"a"}')).toEqual({ agentId: "a", sessionId: null });
    expect(copilotMemoryOf("not json")).toBeNull();
    expect(copilotMemoryOf('{"sessionId":"s"}')).toBeNull();
    expect(copilotMemoryOf(null)).toBeNull();
  });

  it("keeps the remembered agent while it's offered, else takes the first", () => {
    const agents = [{ id: "a" }, { id: "b" }];
    expect(copilotAgentOf("b", agents)).toBe("b");
    expect(copilotAgentOf("gone", agents)).toBe("a");
    expect(copilotAgentOf(undefined, [])).toBeNull();
  });
});

describe("open_page", () => {
  it("opens the project's own pages", () => {
    expect(copilotHref(project, "")).toEqual({ href: base });
    expect(copilotHref(project, `tasks/${id}`)).toEqual({ href: `${base}/tasks/${id}` });
    expect(copilotHref(project, "/knowledge/")).toEqual({ href: `${base}/knowledge` });
    expect(copilotHref(project, `${base}/sessions/${id}`)).toEqual({
      href: `${base}/sessions/${id}`,
    });
  });

  it("refuses anything else", () => {
    for (const path of [
      "tasks",
      "tasks/not-an-id",
      `tasks/${id}/executions`,
      "../../other",
      "https://example.com",
      "members",
      `/orgs/${project.organizationId}/projects/${id}/tasks/${id}`,
    ]) {
      expect(copilotHref(project, path)).toHaveProperty("error");
    }
  });
});

describe("a drafted task", () => {
  it("goes to the new-task form through the URL and comes back as its values", () => {
    const href = taskDraftHref(project, {
      title: " Fix the login ",
      description: "It fails on Safari.",
      requirements: ["REQ-1: works on Safari", " "],
    });
    expect(href.startsWith(`${base}/tasks/new?draft=`)).toBe(true);
    const param = decodeURIComponent(href.slice(href.indexOf("=") + 1));
    expect(taskDraftParam(param)).toEqual({
      title: "Fix the login",
      description: "It fails on Safari.",
      expectedOutcome: "",
      requirements: "REQ-1: works on Safari",
      constraints: "",
    });
  });

  it("is nothing without a title, or when it isn't one", () => {
    expect(taskDraftParam('{"description":"x"}')).toBeUndefined();
    expect(taskDraftParam("{")).toBeUndefined();
    expect(taskDraftParam(["a", "b"])).toBeUndefined();
    expect(taskDraftParam(undefined)).toBeUndefined();
  });
});

describe("a drafted knowledge item", () => {
  it("is checked as the Knowledge page checks it", () => {
    expect(
      knowledgeDraftOf({ type: "decision", title: "Postgres", body: "We use it.", tags: ["db", "db"] }),
    ).toEqual({ request: { type: "decision", title: "Postgres", body: "We use it.", tags: ["db"] } });
    expect(knowledgeDraftOf({ type: "document", title: "x", body: "y" })).toHaveProperty("error");
    expect(knowledgeDraftOf({ type: "fact", title: "", body: "y" })).toHaveProperty("error");
    expect(knowledgeDraftOf(null)).toHaveProperty("error");
  });
});

describe("a task's page for the copilot", () => {
  it("says what the person sees, latest executions first", () => {
    const context = taskPageContext(
      {
        id,
        title: "Fix the login",
        status: "failed",
        failureReason: "verification_failed",
        pausedFor: null,
        description: "It fails on Safari.",
        expectedOutcome: null,
      },
      [
        { number: 1, status: "failed", failureReason: "error", error: "Boom", summary: null },
        { number: 2, status: "failed", failureReason: null, error: null, summary: "Tried twice" },
      ],
    );
    expect(context).toEqual({
      taskId: id,
      title: "Fix the login",
      status: "failed",
      failureReason: "verification_failed",
      description: "It fails on Safari.",
      executions: [
        { number: 2, status: "failed", summary: "Tried twice" },
        { number: 1, status: "failed", failureReason: "error", error: "Boom" },
      ],
      canCancel: false,
      canRetry: true,
    });
  });
});

describe("actions the copilot proposes", () => {
  const artifactId = "44444444-4444-4444-8444-444444444444";

  it("tells it what the task allows and which drafts wait", () => {
    const context = taskPageContext(
      { id, title: "Draft", status: "awaiting_review" },
      [],
      [{ id: artifactId, kind: "text", title: "Answer" }],
    );
    expect(context).toMatchObject({
      canCancel: true,
      canRetry: false,
      draftsWaitingForReview: [{ artifactId, kind: "text", title: "Answer" }],
    });
    expect(taskPageContext({ id, title: "x", status: "failed" }, [])).toMatchObject({
      canCancel: false,
      canRetry: true,
    });
  });

  it("checks the task it names", () => {
    expect(copilotTaskActionOf({ taskId: id })).toEqual({ taskId: id });
    expect(copilotTaskActionOf({ taskId: "../budget" })).toHaveProperty("error");
    expect(copilotTaskActionOf(null)).toHaveProperty("error");
  });

  it("turns the confirmed decision into Hephaestus's request", () => {
    expect(copilotReviewOf({ taskId: id, artifactId, decision: "approve" })).toEqual({
      taskId: id,
      artifactId,
      decision: "approve",
      body: {},
    });
    expect(
      copilotReviewOf({ taskId: id, artifactId, decision: "reject", comment: " Wrong file " }),
    ).toMatchObject({ decision: "reject", body: { comment: "Wrong file" } });
    expect(
      copilotReviewOf({ taskId: id, artifactId, decision: "request_changes", comment: "Shorter" }),
    ).toMatchObject({ decision: "request-changes", body: { comments: [{ body: "Shorter" }] } });
    expect(
      copilotReviewOf({ taskId: id, artifactId, decision: "request_changes" }),
    ).toEqual({ error: "Say what should change." });
    expect(copilotReviewOf({ taskId: id, artifactId: "x", decision: "approve" })).toHaveProperty(
      "error",
    );
    expect(copilotReviewOf({ taskId: id, artifactId, decision: "merge" })).toHaveProperty("error");
  });
});

describe("the copilot outside projects", () => {
  const ORG_ID = "0193a1b2-c3d4-7e5f-8a9b-0000000000a1";
  const P1 = "0193a1b2-c3d4-7e5f-8a9b-0000000000b1";
  const P2 = "0193a1b2-c3d4-7e5f-8a9b-0000000000b2";

  it("holds its conversation in the remembered project while it's offered, else the first", () => {
    const projects = [{ id: P1 }, { id: P2 }];
    expect(copilotHomeKey(ORG_ID)).toBe(`iris-copilot-home:${ORG_ID}`);
    expect(copilotHomeOf(P2, projects)).toBe(P2);
    expect(copilotHomeOf("gone", projects)).toBe(P1);
    expect(copilotHomeOf(null, projects)).toBe(P1);
    expect(copilotHomeOf(P1, [])).toBeNull();
  });

  it("leaves a project's pages to the project's own copilot", () => {
    expect(isProjectPath(`/orgs/${ORG_ID}/projects/${P1}`)).toBe(true);
    expect(isProjectPath(`/orgs/${ORG_ID}/projects/${P1}/tasks/x`)).toBe(true);
    expect(isProjectPath(`/orgs/${ORG_ID}/projects`)).toBe(false);
    expect(isProjectPath(`/orgs/${ORG_ID}/knowledge`)).toBe(false);
  });

  it("opens only the organization's own pages", () => {
    expect(copilotOrganizationHref(ORG_ID, "")).toEqual({ href: `/orgs/${ORG_ID}` });
    expect(copilotOrganizationHref(ORG_ID, `knowledge/${P1}`)).toEqual({
      href: `/orgs/${ORG_ID}/knowledge/${P1}`,
    });
    expect(copilotOrganizationHref(ORG_ID, `/orgs/${ORG_ID}/work`)).toEqual({
      href: `/orgs/${ORG_ID}/work`,
    });
    for (const refused of ["notifications/x", "agents/not-a-uuid", "../other", "https://x", "settings"]) {
      expect(copilotOrganizationHref(ORG_ID, refused)).toHaveProperty("error");
    }
  });
});
