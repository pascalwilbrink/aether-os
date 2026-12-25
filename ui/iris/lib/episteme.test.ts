import { describe, expect, it } from "vitest";

import {
  categoryChoices,
  metadataFromForm,
  metadataStart,
  type Category,
  type MetadataField,
  fileSize,
  RELATIONSHIP_TYPES,
  relationshipLabel,
  scheduleFromForm,
  conceptImportFromForm,
  conceptFieldsFromForm,
  conceptFormValues,
  auditSentence,
  diffLines,
  ownerFilter,
  ownerOf,
  ownerValue,
  parseOwner,
  resourceFromForm,
  scopeFieldsOf,
  scopesFromForm,
  stewardsFromForm,
  tagsFromText,
  versionActions,
} from "./episteme";

const PERSON = "0193a1b2-c3d4-7e5f-8a9b-000000000001";
const PROJECT = "0193a1b2-c3d4-7e5f-8a9b-000000000003";
const TEAM = "0193a1b2-c3d4-7e5f-8a9b-000000000004";

describe("owners", () => {
  it("reads and writes an owner", () => {
    expect(ownerOf({ projectId: PROJECT, departmentId: null })).toEqual({
      kind: "project",
      id: PROJECT,
    });
    expect(ownerOf({ projectId: null, departmentId: null })).toEqual({
      kind: "organization",
    });
    expect(ownerValue({ kind: "department", id: TEAM })).toBe(
      `department:${TEAM}`,
    );
    expect(parseOwner(`project:${PROJECT}`)).toEqual({
      kind: "project",
      id: PROJECT,
    });
    expect(parseOwner("team:x")).toBeNull();
  });

  it("filters the list by owner", () => {
    expect(ownerFilter("organization")).toEqual({ owner: "organization" });
    expect(ownerFilter(`project:${PROJECT}`)).toEqual({ projectId: PROJECT });
    expect(ownerFilter(`department:${TEAM}`)).toEqual({ departmentId: TEAM });
    expect(ownerFilter(undefined)).toEqual({});
  });
});

describe("forms", () => {
  it("reads tags", () => {
    expect(tagsFromText("Security, incident-response security")).toEqual({
      tags: ["security", "incident-response"],
    });
    expect(tagsFromText("not_ok")).toMatchObject({
      error: expect.stringMatching(/isn't a tag/),
    });
  });

  it("reads stewards, needing an owner", () => {
    const stewards = (rows: unknown) =>
      stewardsFromForm({ stewards: JSON.stringify(rows) });
    expect(
      stewards([
        { personId: PERSON, role: "owner" },
        { personId: PERSON, role: "owner" },
        { personId: PERSON, role: "approver" },
        { personId: "", role: "maintainer" },
      ]),
    ).toEqual({
      stewards: [
        { personId: PERSON, role: "owner" },
        { personId: PERSON, role: "approver" },
      ],
    });
    expect(stewards([{ personId: PERSON, role: "maintainer" }])).toMatchObject({
      error: expect.stringMatching(/at least one owner/),
    });
    expect(stewards([{ personId: PERSON, role: "boss" }])).toEqual({
      error: "Choose a role for every steward.",
    });
  });

  it("reads scopes from checkboxes and back", () => {
    const scopes = [
      { type: "project" as const, id: PROJECT },
      { type: "team" as const, id: TEAM },
    ];
    expect(scopesFromForm({ ...scopeFieldsOf(scopes), title: "x" })).toEqual(
      scopes,
    );
    expect(scopesFromForm({ "scope:org:x": "on" })).toEqual([]);
  });

  it("builds a new resource", () => {
    const fields = {
      knowledgeType: "runbook",
      title: " Restarting the queue ",
      owner: `project:${PROJECT}`,
      tags: "ops",
      stewards: JSON.stringify([{ personId: PERSON, role: "owner" }]),
      [`scope:team:${TEAM}`]: "on",
      content: "# Steps\n",
      description: "",
      changeSummary: "",
    };
    expect(resourceFromForm(fields)).toEqual({
      request: {
        knowledgeType: "runbook",
        title: "Restarting the queue",
        description: null,
        tags: ["ops"],
        scopes: [{ type: "team", id: TEAM }],
        stewards: [{ personId: PERSON, role: "owner" }],
        content: "# Steps\n",
        changeSummary: null,
        projectId: PROJECT,
      },
    });
    expect(resourceFromForm({ ...fields, owner: "organization" })).toEqual({
      request: expect.not.objectContaining({ projectId: expect.anything() }),
    });
    expect(resourceFromForm({ ...fields, knowledgeType: "poem" })).toEqual({
      error: "Choose what kind of knowledge it is.",
    });
    expect(resourceFromForm({ ...fields, content: " " })).toEqual({
      error: "Write its content (Markdown).",
    });
  });
});

describe("versionActions", () => {
  const open = { status: "active" as const, openVersion: null };
  it("offers what each state allows", () => {
    expect(versionActions("draft", open)).toEqual(["edit", "submit"]);
    expect(versionActions("in_review", open)).toEqual(["decide", "withdraw"]);
    expect(versionActions("approved", open)).toEqual(["publish"]);
    expect(versionActions("published", open)).toEqual(["restore"]);
    expect(
      versionActions("superseded", {
        ...open,
        openVersion: { id: "v" } as never,
      }),
    ).toEqual([]);
    expect(
      versionActions("draft", { status: "archived", openVersion: null }),
    ).toEqual([]);
  });
});

describe("the record", () => {
  it("says who did what to which version", () => {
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
        { action: "version_published", actor, versionId: "v2" },
        names,
        numbers,
      ),
    ).toBe("Ada published version 2.");
    expect(
      auditSentence(
        {
          action: "version_edited",
          actor: {
            ...actor,
            sub: "x",
            subType: "service_account",
            agentId: "a",
          },
          versionId: "v2",
        },
        names,
        numbers,
      ),
    ).toBe("An agent edited version 2.");
    expect(
      auditSentence(
        { action: "resource_created", actor: null, versionId: null },
        names,
        numbers,
      ),
    ).toBe("Episteme created it.");
  });

  it("splits a diff into lines to show", () => {
    expect(
      diffLines("--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n same").map(
        (line) => line.kind,
      ),
    ).toEqual(["hunk", "removed", "added", "context"]);
  });
});

describe("concepts", () => {
  const BROADER = "0193a1b2-c3d4-7e5f-8a9b-000000000010";
  const RELATED = "0193a1b2-c3d4-7e5f-8a9b-000000000011";
  const form = {
    prefLabel: " P1 incident ",
    altLabels: "P1\nSev 1\n\nP1",
    hiddenLabels: "p-1",
    definition: "An incident that stops customers working.",
    examples: "Checkout is down.\nNot: a typo on a page",
    [`broader:${BROADER}`]: "on",
    [`related:${RELATED}`]: "on",
    [`related:${BROADER}`]: "on",
    exactMatch: "https://example.org/vocab/p1",
    closeMatch: "",
    schemaRef: "",
  };

  it("reads a concept's form and writes it back", () => {
    const parsed = conceptFieldsFromForm(form);
    expect(parsed).toEqual({
      fields: {
        prefLabel: "P1 incident",
        altLabels: ["P1", "Sev 1"],
        hiddenLabels: ["p-1"],
        definition: "An incident that stops customers working.",
        examples: [
          { text: "Checkout is down.", counterexample: false },
          { text: "a typo on a page", counterexample: true },
        ],
        broader: [BROADER],
        related: [RELATED],
        exactMatch: ["https://example.org/vocab/p1"],
        closeMatch: [],
        schemaRef: null,
      },
    });
    if (!("fields" in parsed)) throw new Error("not parsed");
    expect(conceptFieldsFromForm(conceptFormValues(parsed.fields))).toEqual(
      parsed,
    );
  });

  it("says what's missing or wrong", () => {
    expect(conceptFieldsFromForm({ ...form, prefLabel: "" })).toHaveProperty(
      "error",
    );
    expect(conceptFieldsFromForm({ ...form, definition: "" })).toHaveProperty(
      "error",
    );
    expect(
      conceptFieldsFromForm({ ...form, exactMatch: "not an iri" }),
    ).toEqual({
      error: '"not an iri" isn\'t an IRI (e.g. https://schema.org/Customer).',
    });
    expect(conceptFieldsFromForm({ ...form, examples: "Not:" })).toHaveProperty(
      "error",
    );
  });

  it("makes a concept's request, titled by its term, its Markdown optional", () => {
    const parsed = resourceFromForm({
      ...form,
      knowledgeType: "concept",
      stewards: JSON.stringify([{ personId: PERSON, role: "owner" }]),
      content: "",
    });
    expect(parsed).toMatchObject({
      request: {
        knowledgeType: "concept",
        title: "P1 incident",
        content: "",
        fields: { prefLabel: "P1 incident", broader: [BROADER] },
      },
    });
  });
});

describe("importing a glossary", () => {
  const stewards = JSON.stringify([
    { personId: "0196a1b2-0000-7000-8000-000000000001", role: "owner" },
  ]);
  const project = "0196a1b2-0000-7000-8000-000000000009";

  it("builds the request with its owner, scopes and tags", () => {
    expect(
      conceptImportFromForm({
        format: "csv",
        content: "label,definition\nP1,Worst.",
        owner: `project:${project}`,
        tags: "ops, on-call",
        stewards,
      }),
    ).toEqual({
      request: {
        format: "csv",
        content: "label,definition\nP1,Worst.",
        scopes: [],
        stewards: [
          { personId: "0196a1b2-0000-7000-8000-000000000001", role: "owner" },
        ],
        tags: ["ops", "on-call"],
        projectId: project,
      },
    });
  });

  it("refuses what Episteme would", () => {
    expect(conceptImportFromForm({ format: "xml", content: "x", stewards })).toEqual({
      error: "Choose the file's format: CSV or SKOS in JSON-LD.",
    });
    expect(conceptImportFromForm({ format: "csv", content: " ", stewards })).toHaveProperty("error");
    expect(
      conceptImportFromForm({ format: "jsonld", content: "{}", stewards: "[]" }),
    ).toHaveProperty("error");
  });
});

describe("governance over time", () => {
  const now = new Date("2027-01-10T12:00:00.000Z");

  it("reads the review schedule's form", () => {
    expect(scheduleFromForm({}, now)).toEqual({
      request: { reviewIntervalDays: null, expiresAt: null },
    });
    expect(
      scheduleFromForm({ reviewIntervalDays: "90", expiresAt: "2027-06-30" }, now),
    ).toEqual({
      request: {
        reviewIntervalDays: 90,
        expiresAt: "2027-06-30T23:59:59.000Z",
      },
    });
    expect(scheduleFromForm({ reviewIntervalDays: "0" }, now)).toHaveProperty(
      "error",
    );
    expect(scheduleFromForm({ reviewIntervalDays: "1.5" }, now)).toHaveProperty(
      "error",
    );
    expect(scheduleFromForm({ expiresAt: "2027-01-09" }, now)).toEqual({
      error: "The expiry has to be in the future.",
    });
    expect(scheduleFromForm({ expiresAt: "soon" }, now)).toHaveProperty("error");
  });

  it("names links from each side", () => {
    expect(relationshipLabel("depends_on", "outgoing")).toBe("Depends on");
    expect(relationshipLabel("depends_on", "incoming")).toBe("Depended on by");
    expect(relationshipLabel("supersedes", "incoming")).toBe("Replaced by");
    expect(RELATIONSHIP_TYPES.map((t) => t.value)).not.toContain("supersedes");
  });

  it("writes sizes and the record's new actions", () => {
    expect(fileSize(820)).toBe("820 B");
    expect(fileSize(14_000)).toBe("14 KB");
    expect(fileSize(3_355_443)).toBe("3.2 MB");
    expect(
      auditSentence(
        { action: "review_due", actor: null, versionId: null },
        () => undefined,
        () => undefined,
      ),
    ).toBe("Episteme marked it due for review.");
  });
});

describe("taxonomy in forms", () => {
  const schema = [
    { key: "effectiveFrom", label: "Effective from", type: "date", required: true, options: null, description: null },
    { key: "pages", label: "Pages", type: "number", required: false, options: null, description: null },
    { key: "external", label: "External", type: "boolean", required: false, options: null, description: null },
  ] as MetadataField[];

  it("reads metadata from the form by type", () => {
    expect(
      metadataFromForm({ "meta:effectiveFrom": "2027-01-01", "meta:pages": "12", "meta:external": "on" }, schema),
    ).toEqual({ metadata: { effectiveFrom: "2027-01-01", pages: 12, external: true } });
    expect(metadataFromForm({ "meta:pages": " " }, schema)).toEqual({ metadata: { external: false } });
    expect(metadataFromForm({ "meta:pages": "many" }, schema)).toEqual({ error: "Pages must be a number." });
    expect(metadataStart({ pages: 12, external: true })).toEqual({ "meta:pages": "12", "meta:external": "true" });
  });

  it("names child categories after their parents", () => {
    const category = (id: string, name: string, parentId: string | null) =>
      ({ id, name, parentId, description: null, resourceCount: 0, createdAt: "", updatedAt: "", version: 1 }) as Category;
    expect(categoryChoices([category("h", "Hiring", "p"), category("p", "People", null)])).toEqual([
      { id: "p", name: "People" },
      { id: "h", name: "People › Hiring" },
    ]);
  });
});
