import { describe, expect, it } from "vitest";

import type {
  KnowledgeResource,
  KnowledgeVersionSummary,
} from "./api/episteme";
import {
  attentionOf,
  auditSentence,
  breakdown,
  filterFrom,
  filterResources,
  indexingOf,
  knowledgeTotals,
  reviewQueue,
  scopesFrom,
  stewardsFrom,
} from "./governance";

const NOW = new Date("2026-12-24T12:00:00.000Z");
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 86_400_000).toISOString();

const version = (
  patch: Partial<KnowledgeVersionSummary> = {},
): KnowledgeVersionSummary => ({
  id: "v1",
  resourceId: "r",
  number: 1,
  state: "published",
  checksum: "c",
  changeSummary: null,
  basedOnVersionId: null,
  authoredBy: {
    sub: "u",
    subType: "user",
    agentId: null,
    agentVersionId: null,
    taskId: null,
  },
  revision: 1,
  createdAt: daysAgo(10),
  updatedAt: daysAgo(10),
  submittedAt: null,
  approvedAt: null,
  publishedAt: null,
  indexing: null,
  ...patch,
});

const resource = (
  id: string,
  patch: Partial<KnowledgeResource> = {},
): KnowledgeResource =>
  ({
    id,
    organizationId: "o",
    projectId: null,
    departmentId: null,
    knowledgeType: "policy",
    title: `Resource ${id}`,
    description: null,
    tags: [],
    status: "active",
    scopes: [],
    stewards: [{ personId: "p1", role: "owner" }],
    publishedVersion: null,
    openVersion: null,
    latestVersionNumber: 1,
    publishedAt: null,
    archivedAt: null,
    createdBy: {
      sub: "u",
      subType: "user",
      agentId: null,
      agentVersionId: null,
      taskId: null,
    },
    createdAt: daysAgo(30),
    updatedAt: daysAgo(1),
    version: 1,
    ...patch,
  }) as KnowledgeResource;

const indexed = (status: "pending" | "indexed" | "failed") =>
  version({
    indexing: {
      status,
      itemId: null,
      chunkCount: null,
      error: status === "failed" ? "boom" : null,
    } as never,
  });

describe("attentionOf", () => {
  it("flags knowledge nobody can find", () => {
    expect(
      attentionOf(resource("a", { publishedVersion: indexed("failed") }), NOW),
    ).toEqual(["Not searchable: indexing failed"]);
    expect(
      attentionOf(
        resource("a", {
          publishedVersion: indexed("pending"),
          publishedAt: daysAgo(1),
        }),
        NOW,
      ),
    ).toEqual(["Still not searchable an hour after publishing"]);
    expect(
      attentionOf(
        resource("a", {
          publishedVersion: indexed("pending"),
          publishedAt: NOW.toISOString(),
        }),
        NOW,
      ),
    ).toEqual([]);
  });

  it("flags reviews that wait, approvals not published, and expiry", () => {
    expect(
      attentionOf(
        resource("a", {
          openVersion: version({ state: "in_review", submittedAt: daysAgo(9) }),
        }),
        NOW,
      ),
    ).toEqual(["Waiting 9 days for review"]);
    expect(
      attentionOf(
        resource("a", {
          openVersion: version({ state: "in_review", submittedAt: daysAgo(2) }),
        }),
        NOW,
      ),
    ).toEqual([]);
    expect(
      attentionOf(
        resource("a", { openVersion: version({ state: "approved" }) }),
        NOW,
      ),
    ).toEqual(["Approved, not published"]);
    expect(attentionOf(resource("a", { status: "expired" }), NOW)).toEqual([
      "Expired",
    ]);
    const inDays = (days: number) =>
      new Date(NOW.getTime() + days * 86_400_000).toISOString();
    expect(
      attentionOf(
        resource("a", { status: "active", expiresAt: inDays(10) }),
        NOW,
      ),
    ).toEqual(["Expires in 10 days"]);
    expect(
      attentionOf(
        resource("a", { status: "active", expiresAt: inDays(30) }),
        NOW,
      ),
    ).toEqual([]);
  });

  it("never flags archived knowledge", () => {
    expect(
      attentionOf(
        resource("a", {
          status: "archived",
          publishedVersion: indexed("failed"),
        }),
        NOW,
      ),
    ).toEqual([]);
  });
});

describe("filters", () => {
  const resources = [
    resource("org", { title: "Travel policy" }),
    resource("dep", {
      departmentId: "d1",
      knowledgeType: "runbook",
      stewards: [{ personId: "p2", role: "owner" }],
    }),
    resource("old", { status: "archived" }),
    resource("bad", { projectId: "pr1", publishedVersion: indexed("failed") }),
  ];
  const ids = (params: Record<string, string>) =>
    filterResources(resources, filterFrom(params), NOW).map((r) => r.id);

  it("leaves archived knowledge out unless asked for", () => {
    expect(ids({})).toEqual(["org", "dep", "bad"]);
    expect(ids({ status: "archived" })).toEqual(["old"]);
  });

  it("filters by owner, kind, steward, title and attention", () => {
    expect(ids({ owner: "organization" })).toEqual(["org"]);
    expect(ids({ owner: "department:d1" })).toEqual(["dep"]);
    expect(ids({ type: "runbook" })).toEqual(["dep"]);
    expect(ids({ team: "t9" })).toEqual([]);
    expect(ids({ steward: "p2" })).toEqual(["dep"]);
    expect(ids({ q: "travel" })).toEqual(["org"]);
    expect(ids({ attention: "1" })).toEqual(["bad"]);
  });

  it("ignores a kind or status that doesn't exist", () => {
    expect(filterFrom({ type: "poem", status: "lost" })).toMatchObject({
      type: undefined,
      status: undefined,
    });
  });
});

describe("totals and breakdown", () => {
  const resources = [
    resource("a", {
      publishedVersion: version(),
      scopes: [{ type: "team", id: "t1" }],
    }),
    resource("b", {
      departmentId: "d1",
      openVersion: version({ state: "in_review", submittedAt: daysAgo(1) }),
    }),
    resource("c", { departmentId: "d1", publishedVersion: indexed("failed") }),
    resource("z", { status: "archived", departmentId: "d2" }),
  ];

  it("counts the current knowledge", () => {
    expect(knowledgeTotals(resources, NOW)).toEqual({
      resources: 3,
      published: 2,
      inReview: 1,
      attention: 1,
    });
  });

  it("breaks it down by owner and by the teams it applies to", () => {
    const { owners, teams } = breakdown(
      resources,
      {
        departments: [
          { id: "d1", name: "Engineering" },
          { id: "d2", name: "Sales" },
        ],
        projects: [{ id: "p1", name: "Apollo" }],
        teams: [
          { id: "t1", name: "Platform" },
          { id: "t2", name: "Empty" },
        ],
      },
      NOW,
    );
    expect(
      owners.map(({ label, resources, published, attention }) => [
        label,
        resources,
        published,
        attention,
      ]),
    ).toEqual([
      ["The organization", 1, 1, 0],
      ["Engineering", 2, 1, 1],
    ]);
    expect(teams.map((t) => [t.label, t.resources])).toEqual([["Platform", 1]]);
  });
});

describe("reviewQueue", () => {
  it("lists versions in review, longest waiting first, then approved ones", () => {
    const queue = reviewQueue(
      [
        resource("approved", {
          openVersion: version({ state: "approved", approvedAt: daysAgo(20) }),
        }),
        resource("new", {
          openVersion: version({ state: "in_review", submittedAt: daysAgo(1) }),
        }),
        resource("old", {
          openVersion: version({ state: "in_review", submittedAt: daysAgo(5) }),
          stewards: [
            { personId: "p1", role: "owner" },
            { personId: "p9", role: "approver" },
          ],
        }),
        resource("draft", { openVersion: version({ state: "draft" }) }),
      ],
      NOW,
    );
    expect(
      queue.map((entry) => [
        entry.resource.id,
        entry.waitingDays,
        entry.approvers,
      ]),
    ).toEqual([
      ["old", 5, ["p9"]],
      ["new", 1, []],
      ["approved", 20, []],
    ]);
  });
});

describe("forms", () => {
  it("needs an owner among the stewards, and keeps each person once per role", () => {
    expect(
      stewardsFrom(JSON.stringify([{ personId: "p1", role: "maintainer" }])),
    ).toHaveProperty("error");
    expect(
      stewardsFrom(
        JSON.stringify([
          { personId: "p1", role: "owner" },
          { personId: "p1", role: "owner" },
          { personId: "", role: "reviewer" },
          { personId: "p2", role: "approver" },
        ]),
      ),
    ).toEqual({
      stewards: [
        { personId: "p1", role: "owner" },
        { personId: "p2", role: "approver" },
      ],
    });
    expect(stewardsFrom("not json")).toHaveProperty("error");
    expect(
      stewardsFrom(JSON.stringify([{ personId: "p1", role: "boss" }])),
    ).toHaveProperty("error");
  });

  it("reads the checked scopes", () => {
    expect(
      scopesFrom([
        ["scope:team:t1", "on"],
        ["scope:department:d1", "on"],
        ["scope:planet:x", "on"],
        ["other", "on"],
      ]),
    ).toEqual([
      { type: "team", id: "t1" },
      { type: "department", id: "d1" },
    ]);
  });
});

describe("the record", () => {
  it("says who did what, with the version and the reason", () => {
    const names = (sub: string) => (sub === "u1" ? "Ada" : undefined);
    const numbers = (id: string) => (id === "v2" ? 2 : undefined);
    const actor = {
      sub: "u1",
      subType: "user" as const,
      agentId: null,
      agentVersionId: null,
      taskId: null,
    };
    expect(
      auditSentence(
        { action: "version_published", actor, versionId: "v2", reason: null },
        names,
        numbers,
      ),
    ).toBe("Ada published version 2.");
    expect(
      auditSentence(
        {
          action: "resource_archived",
          actor: null,
          versionId: null,
          reason: "Replaced",
        },
        names,
        numbers,
      ),
    ).toBe("Episteme archived it: Replaced.");
  });

  it("says whether a published version is searchable", () => {
    expect(indexingOf(indexed("failed"))).toMatchObject({
      label: "Indexing failed",
      error: "boom",
    });
    expect(indexingOf(null)).toBeNull();
  });
});
