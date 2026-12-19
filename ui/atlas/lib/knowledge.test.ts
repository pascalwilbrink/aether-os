import { describe, expect, it } from "vitest";

import type {
  KnowledgeResource,
  KnowledgeVersionSummary,
} from "./api/episteme";
import type { Person } from "./api/polis";
import {
  actorName,
  approvedOf,
  auditSentence,
  contentOf,
  diffLines,
  filterKnowledge,
  knowledgeRows,
  mayDo,
  mayHaveApproved,
  personsOfUser,
  resourceFrom,
  scopeGroups,
  scopesFrom,
  shownVersion,
  stewardsFrom,
  tagsFrom,
} from "./knowledge";

const user = (sub: string) => ({
  sub,
  subType: "user" as const,
  agentId: null,
  agentVersionId: null,
  taskId: null,
});
const version = (
  number: number,
  state: KnowledgeVersionSummary["state"],
): KnowledgeVersionSummary =>
  ({
    id: `v${number}`,
    number,
    state,
    authoredBy: user("ada"),
  }) as KnowledgeVersionSummary;
const resource = (change: Partial<KnowledgeResource> = {}): KnowledgeResource =>
  ({
    id: "r1",
    title: "Code review policy",
    knowledgeType: "policy",
    tags: ["quality"],
    projectId: null,
    departmentId: null,
    status: "draft",
    stewards: [{ role: "owner", personId: "p-ada" }],
    publishedVersion: null,
    openVersion: version(1, "draft"),
    latestVersionNumber: 1,
    updatedAt: "2026-12-19T10:00:00Z",
    ...change,
  }) as KnowledgeResource;
const persons = [
  { id: "p-ada", name: "Ada", userId: "ada" },
  { id: "p-bo", name: "Bo", userId: null },
] as Person[];
const form = (entries: [string, string][]) => {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
};

describe("the list", () => {
  const rows = knowledgeRows(
    [
      resource(),
      resource({
        id: "r2",
        title: "Deploy runbook",
        knowledgeType: "runbook",
        departmentId: "d1",
        status: "active",
        publishedVersion: version(1, "published"),
        openVersion: null,
      }),
      resource({
        id: "r3",
        title: "Old",
        status: "archived",
        openVersion: null,
      }),
    ],
    persons,
    [{ id: "d1", name: "Engineering" }],
    [],
  );
  const ids = (filter: Partial<Parameters<typeof filterKnowledge>[1]>) =>
    filterKnowledge(rows, {
      query: "",
      type: "all",
      status: "current",
      ...filter,
    }).map((row) => row.id);

  it("names who owns a resource and who answers for it", () => {
    expect(rows[0]).toMatchObject({ ownedBy: "Organization", owners: ["Ada"] });
    expect(rows[1].ownedBy).toBe("Engineering");
  });

  it("leaves archived ones out until asked for", () => {
    expect(ids({})).toEqual(["r1", "r2"]);
    expect(ids({ status: "archived" })).toEqual(["r3"]);
  });

  it("filters by type, what's going on, and words", () => {
    expect(ids({ type: "runbook" })).toEqual(["r2"]);
    expect(ids({ status: "draft" })).toEqual(["r1"]);
    expect(ids({ status: "published" })).toEqual(["r2"]);
    expect(ids({ query: "engineering deploy" })).toEqual(["r2"]);
  });
});

describe("what waits to be published", () => {
  it("looks only where there's a version the resource doesn't name", () => {
    expect(mayHaveApproved(resource())).toBe(false);
    expect(mayHaveApproved(resource({ openVersion: null }))).toBe(true);
    expect(
      mayHaveApproved(
        resource({
          openVersion: null,
          publishedVersion: version(1, "published"),
        }),
      ),
    ).toBe(false);
    expect(
      mayHaveApproved(resource({ openVersion: null, status: "archived" })),
    ).toBe(false);
  });

  it("takes the newest approved version", () => {
    expect(
      approvedOf([version(3, "rejected"), version(2, "approved")])?.id,
    ).toBe("v2");
    expect(approvedOf([version(1, "published")])).toBeNull();
  });
});

describe("mayDo", () => {
  it("lets the author, owners and maintainers edit", () => {
    const bo = resource({ stewards: [{ role: "owner", personId: "p-bo" }] });
    expect(mayDo(bo, version(1, "draft"), "ada", new Set()).edit).toBe(true);
    expect(mayDo(bo, version(1, "draft"), "cy", new Set()).edit).toBe(false);
    expect(
      mayDo(resource(), version(1, "draft"), "x", new Set(["p-ada"])).edit,
    ).toBe(true);
  });

  it("leaves approving to the approvers when there are any", () => {
    const named = resource({
      stewards: [{ role: "approver", personId: "p-bo" }],
    });
    expect(
      mayDo(resource(), version(1, "in_review"), "x", new Set()).approve,
    ).toBe(true);
    expect(
      mayDo(named, version(1, "in_review"), "ada", new Set(["p-ada"])).approve,
    ).toBe(false);
    expect(
      mayDo(named, version(1, "in_review"), "bo", new Set(["p-bo"])).approve,
    ).toBe(true);
  });

  it("finds the person a user is", () => {
    expect([...personsOfUser(persons, "ada")]).toEqual(["p-ada"]);
  });
});

describe("shownVersion", () => {
  const versions = [version(2, "draft"), version(1, "published")];
  it("shows the one asked for, else the published, else the newest", () => {
    const published = resource({ publishedVersion: versions[1] });
    expect(shownVersion(versions, "v2", published)?.id).toBe("v2");
    expect(shownVersion(versions, undefined, published)?.id).toBe("v1");
    expect(shownVersion(versions, "nope", resource())?.id).toBe("v2");
  });
});

describe("forms", () => {
  const valid: [string, string][] = [
    ["knowledgeType", "policy"],
    ["title", " Code review "],
    ["ownedBy", "department:d1"],
    ["ownerId", "p-ada"],
    ["tags", "Quality, git  quality"],
    ["content", "# Rules\r\nOne\r\n"],
  ];

  it("makes a resource, with the content's line ends as they are in a file", () => {
    expect(resourceFrom(form(valid))).toEqual({
      departmentId: "d1",
      knowledgeType: "policy",
      title: "Code review",
      description: null,
      tags: ["quality", "git"],
      stewards: [{ role: "owner", personId: "p-ada" }],
      content: "# Rules\nOne\n",
    });
  });

  it("adds an approver when there's one", () => {
    const made = resourceFrom(form([...valid, ["approverId", "p-bo"]]));
    expect("stewards" in made && made.stewards).toContainEqual({
      role: "approver",
      personId: "p-bo",
    });
  });

  it("says what's missing", () => {
    for (const name of ["knowledgeType", "title", "ownerId", "content"]) {
      expect(
        resourceFrom(form(valid.filter(([key]) => key !== name))),
      ).toHaveProperty("error");
    }
    expect(tagsFrom("not_a_tag")).toHaveProperty("error");
  });

  it("reads stewards by row, each once, with an owner", () => {
    const rows: [string, string][] = [
      ["person", "p-ada"],
      ["role", "owner"],
      ["person", "p-ada"],
      ["role", "owner"],
      ["person", ""],
      ["role", "reviewer"],
      ["person", "p-bo"],
      ["role", "approver"],
    ];
    expect(stewardsFrom(form(rows))).toEqual([
      { role: "owner", personId: "p-ada" },
      { role: "approver", personId: "p-bo" },
    ]);
    expect(stewardsFrom(form(rows.slice(4)))).toHaveProperty("error");
  });

  it("reads scopes and ignores what isn't one", () => {
    expect(
      scopesFrom(
        form([
          ["scope", "team:t1"],
          ["scope", "x:1"],
          ["scope", "team:t1"],
        ]),
      ),
    ).toEqual([{ type: "team", id: "t1" }]);
  });

  it("offers archived scopes only while chosen", () => {
    const departments = [
      { id: "d1", name: "Old", status: "archived" as const },
      { id: "d2", name: "Older", status: "archived" as const },
    ];
    expect(
      scopeGroups([{ type: "department", id: "d1" }], departments, [], []),
    ).toEqual([
      {
        label: "Departments",
        options: [{ value: "department:d1", label: "Old (archived)" }],
      },
    ]);
  });

  it("keeps content that isn't CRLF", () => {
    expect(contentOf(form([["content", "a\nb"]]))).toBe("a\nb");
  });
});

describe("what happened", () => {
  const names = new Map([
    ["ada", "Ada"],
    ["agent-1", "Chief Architect"],
  ]);

  it("names people, agents and Episteme itself", () => {
    expect(actorName(user("ada"), names)).toBe("Ada");
    expect(
      actorName(
        { ...user("sa"), subType: "service_account", agentId: "agent-1" },
        names,
      ),
    ).toBe("Chief Architect");
    expect(actorName(null, names)).toBe("Episteme");
  });

  it("says which version a change was about", () => {
    expect(
      auditSentence(
        { action: "version_published", actor: user("ada"), versionId: "v2" },
        names,
        [{ id: "v2", number: 2 }],
      ),
    ).toBe("Ada published version 2");
    expect(
      auditSentence(
        { action: "version_submitted", actor: user("ada"), versionId: "gone" },
        names,
        [],
      ),
    ).toBe("Ada submitted a version for review");
    expect(
      auditSentence(
        { action: "stewards_changed", actor: user("ada"), versionId: null },
        names,
        [],
      ),
    ).toBe("Ada changed who answers for it");
  });

  it("shows a diff without its headers", () => {
    expect(
      diffLines(
        "--- a\n+++ b\n@@ -1,2 +1,2 @@\n same\n-old\n+new\n\\ No newline at end of file\n",
      ),
    ).toEqual([
      { kind: "gap", text: "@@ -1,2 +1,2 @@" },
      { kind: "same", text: "same" },
      { kind: "removed", text: "old" },
      { kind: "added", text: "new" },
    ]);
    expect(diffLines("")).toEqual([]);
  });
});
