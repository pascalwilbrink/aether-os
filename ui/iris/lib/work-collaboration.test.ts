import { describe, expect, it } from "vitest";

import {
  actorName,
  artifactHref,
  artifactLinkOf,
  commentBodyOf,
  fromTemplateOf,
  handoffOf,
  partRowsOf,
  partsOf,
  queueFieldsOf,
  queueOf,
  queuePath,
  queueSummary,
  templateFieldsOf,
  templateOf,
  templatePath,
  type WorkQueue,
  type WorkTemplate,
} from "./work";

const ORG = "00000000-0000-4000-8000-000000000000";
const PROJECT = "11111111-1111-4111-8111-111111111111";
const PERSON = "22222222-2222-4222-8222-222222222222";
const AGENT = "33333333-3333-4333-8333-333333333333";
const TEAM = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";

const names = new Map([
  [`person:${PERSON}`, "Ada"],
  [`user:user-1`, "Ada"],
  [`agent:${AGENT}`, "Coder"],
  [`team:${TEAM}`, "Platform"],
]);

describe("actorName", () => {
  it("names people by their user, agents by their agent, and Aether-os", () => {
    const actor = { agentId: null } as const;
    expect(actorName({ ...actor, sub: "user-1", subType: "user" }, names)).toBe(
      "Ada",
    );
    expect(actorName({ ...actor, sub: "user-9", subType: "user" }, names)).toBe(
      "Someone",
    );
    expect(
      actorName(
        { sub: "sa-1", subType: "service_account", agentId: AGENT },
        names,
      ),
    ).toBe("Coder");
    expect(
      actorName({ ...actor, sub: "kairos", subType: "service" }, names),
    ).toBe("Aether-os");
  });
});

describe("commentBodyOf", () => {
  it("needs text, at most 20,000 characters", () => {
    expect(commentBodyOf({ body: "  Looks good.  " })).toEqual({
      body: "Looks good.",
    });
    expect(commentBodyOf({ body: " " })).toHaveProperty("error");
    expect(commentBodyOf({ body: "x".repeat(20001) })).toHaveProperty("error");
  });
});

describe("artifactLinkOf", () => {
  it("reads a pull request from its URL or owner/name#number", () => {
    expect(
      artifactLinkOf({
        kind: "pull_request",
        role: "output",
        where: "https://github.com/acme/app/pull/12/files",
      }),
    ).toEqual({
      request: {
        kind: "pull_request",
        role: "output",
        repository: "acme/app",
        number: 12,
      },
    });
    expect(
      artifactLinkOf({
        kind: "pull_request",
        role: "evidence",
        where: "acme/app#7",
        title: "The fix",
      }),
    ).toEqual({
      request: {
        kind: "pull_request",
        role: "evidence",
        repository: "acme/app",
        number: 7,
        title: "The fix",
      },
    });
    expect(
      artifactLinkOf({ kind: "pull_request", role: "output", where: "12" }),
    ).toHaveProperty("error");
  });

  it("takes https pages and chosen knowledge only", () => {
    expect(
      artifactLinkOf({
        kind: "link",
        role: "reference",
        where: "https://example.com/spec",
      }),
    ).toEqual({
      request: {
        kind: "link",
        role: "reference",
        url: "https://example.com/spec",
      },
    });
    expect(
      artifactLinkOf({ kind: "link", role: "reference", where: "http://x.y" }),
    ).toHaveProperty("error");
    expect(
      artifactLinkOf({
        kind: "knowledge_item",
        role: "input",
        knowledgeItemId: ITEM,
      }),
    ).toEqual({
      request: { kind: "knowledge_item", role: "input", knowledgeItemId: ITEM },
    });
    expect(
      artifactLinkOf({ kind: "file", role: "input", where: ITEM }),
    ).toHaveProperty("error");
    expect(
      artifactLinkOf({ kind: "link", role: "nope", where: "https://x.y" }),
    ).toHaveProperty("error");
  });
});

describe("artifactHref", () => {
  const none = {
    url: null,
    repository: null,
    number: null,
    fileId: null,
    knowledgeItemId: null,
    taskId: null,
  };
  const project = `/orgs/${ORG}/projects/${PROJECT}`;
  it("opens each kind where it lives, a project's only in the project", () => {
    expect(
      artifactHref(
        { ...none, kind: "pull_request", repository: "acme/app", number: 3 },
        null,
      ),
    ).toBe("https://github.com/acme/app/pull/3");
    expect(artifactHref({ ...none, kind: "file", fileId: ITEM }, project)).toBe(
      `${project}/files/${ITEM}/download`,
    );
    expect(artifactHref({ ...none, kind: "file", fileId: ITEM }, null)).toBe(
      null,
    );
    expect(
      artifactHref({ ...none, kind: "task_artifact", taskId: ITEM }, project),
    ).toBe(`${project}/tasks/${ITEM}`);
    expect(
      artifactHref(
        { ...none, kind: "knowledge_item", knowledgeItemId: ITEM },
        project,
      ),
    ).toBe(`${project}/knowledge/${ITEM}`);
  });
});

describe("handoffOf", () => {
  it("needs whom, what and why", () => {
    expect(
      handoffOf({
        to: `person:${PERSON}`,
        kind: "review",
        reason: " Check it ",
      }),
    ).toEqual({
      request: {
        kind: "review",
        to: { kind: "person", id: PERSON },
        reason: "Check it",
      },
    });
    expect(handoffOf({ to: "", kind: "review", reason: "x" })).toHaveProperty(
      "error",
    );
    expect(
      handoffOf({ to: `person:${PERSON}`, kind: "fire", reason: "x" }),
    ).toHaveProperty("error");
    expect(
      handoffOf({ to: `person:${PERSON}`, kind: "review", reason: "" }),
    ).toHaveProperty("error");
  });
});

describe("queues", () => {
  const queue: WorkQueue = {
    id: ITEM,
    organizationId: ORG,
    projectId: PROJECT,
    name: "Triage",
    description: "",
    owner: { kind: "team", id: TEAM },
    filter: {
      statuses: ["backlog", "todo"],
      types: ["bug"],
      responsible: { kind: "none" },
      teamId: TEAM,
    },
    createdBy: {
      sub: "user-1",
      subType: "user",
      agentId: null,
      agentVersionId: null,
      taskId: null,
    },
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    version: 1,
  };

  it("reads its form and back", () => {
    const fields = queueFieldsOf(queue);
    expect(fields).toMatchObject({
      name: "Triage",
      owner: `team:${TEAM}`,
      responsible: "none",
      "status:backlog": "on",
      "status:todo": "on",
      "type:bug": "on",
    });
    expect(queueOf(fields)).toEqual({
      request: { name: "Triage", owner: queue.owner, filter: queue.filter },
    });
  });

  it("leaves out what isn't chosen and checks the owner", () => {
    expect(
      queueOf({ name: "All open", responsible: `agent:${AGENT}` }),
    ).toEqual({
      request: {
        name: "All open",
        owner: null,
        filter: { responsible: { kind: "agent", id: AGENT } },
      },
    });
    expect(queueOf({ name: "" })).toHaveProperty("error");
    expect(queueOf({ name: "X", owner: `agent:${AGENT}` })).toHaveProperty(
      "error",
    );
  });

  it("says what it holds", () => {
    expect(queueSummary(queue.filter, names)).toBe(
      "Backlog or to do bug that nobody is responsible for, and that Platform owns.",
    );
    expect(queueSummary({}, names)).toBe("Open work.");
    expect(
      queueSummary(
        { priorities: ["urgent"], reviewer: { kind: "team", id: TEAM } },
        names,
      ),
    ).toBe("Urgent-priority open work that Platform reviews.");
  });

  it("has paths in its scope", () => {
    expect(queuePath({ organizationId: ORG, projectId: null }, ITEM)).toBe(
      `/orgs/${ORG}/work/queues/${ITEM}`,
    );
    expect(templatePath({ organizationId: ORG, projectId: PROJECT })).toBe(
      `/orgs/${ORG}/projects/${PROJECT}/work/templates`,
    );
  });
});

describe("templates", () => {
  const template: WorkTemplate = {
    id: ITEM,
    organizationId: ORG,
    projectId: null,
    name: "Incident",
    description: "When something is down",
    status: "active",
    content: {
      type: "incident",
      title: "Incident",
      description: "Something is down.",
      priority: "urgent",
      needsReview: true,
      requirements: [{ key: "REQ-1", description: "Service restored" }],
      constraints: [],
      acceptanceCriteria: [],
      expectedOutcome: null,
      responsible: { kind: "person", id: PERSON },
      parts: [
        {
          type: "research",
          title: "Find the cause",
          responsible: { kind: "agent", id: AGENT },
          description: "Look at the logs.",
        },
      ],
    },
    createdBy: {
      sub: "user-1",
      subType: "user",
      agentId: null,
      agentVersionId: null,
      taskId: null,
    },
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    version: 1,
  };

  it("reads its form and back, keeping the parts' briefs", () => {
    const fields = {
      ...templateFieldsOf(template),
      parts: JSON.stringify(partRowsOf(template.content.parts)),
    };
    expect(templateOf(fields)).toEqual({
      request: {
        name: "Incident",
        description: "When something is down",
        content: {
          type: "incident",
          title: "Incident",
          description: "Something is down.",
          priority: "urgent",
          needsReview: true,
          requirements: [{ key: "REQ-1", description: "Service restored" }],
          constraints: [],
          acceptanceCriteria: [],
          expectedOutcome: null,
          responsible: { kind: "person", id: PERSON },
          parts: [
            {
              type: "research",
              title: "Find the cause",
              responsible: { kind: "agent", id: AGENT },
              description: "Look at the logs.",
            },
          ],
        },
      },
    });
  });

  it("skips empty parts and checks the rest", () => {
    expect(
      partsOf(
        JSON.stringify([
          { title: " ", type: "task", responsible: "" },
          { title: "Write it up", type: "task", responsible: "" },
        ]),
      ),
    ).toEqual({
      parts: [{ title: "Write it up", type: "task", responsible: null }],
    });
    expect(
      partsOf(JSON.stringify([{ title: "X", type: "nope", responsible: "" }])),
    ).toHaveProperty("error");
    expect(partsOf("not json")).toHaveProperty("error");
  });

  it("makes work where it's asked, with what replaces the template's", () => {
    expect(
      fromTemplateOf({
        project: PROJECT,
        status: "todo",
        title: "Sign-in is down",
        priority: "",
        dueAt: "",
      }),
    ).toEqual({
      request: {
        projectId: PROJECT,
        status: "todo",
        source: { kind: "person" },
        title: "Sign-in is down",
      },
    });
    expect(fromTemplateOf({})).toEqual({
      request: {
        projectId: null,
        status: "backlog",
        source: { kind: "person" },
      },
    });
    expect(fromTemplateOf({ project: "nope" })).toHaveProperty("error");
  });
});
