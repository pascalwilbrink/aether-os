import { describe, expect, it } from "vitest";

import type { ConceptSummary } from "./api/episteme";
import {
  ambiguousLabels,
  conceptTrees,
  danglingBroader,
  missTotals,
  ownerKeyOf,
} from "./vocabulary";

const concept = (
  id: string,
  prefLabel: string,
  extra: Partial<ConceptSummary> = {},
): ConceptSummary => ({
  resourceId: id,
  versionId: `${id}-v`,
  versionNumber: 1,
  projectId: null,
  departmentId: null,
  scopes: [],
  prefLabel,
  altLabels: [],
  definition: `${prefLabel}.`,
  match: null,
  appliesHere: null,
  broaderIds: [],
  ...extra,
});

describe("the vocabulary", () => {
  const incident = concept("i", "Incident");
  const p1 = concept("p1", "P1 incident", {
    broaderIds: ["i"],
    altLabels: ["Sev 1"],
  });
  const p2 = concept("p2", "P2 incident", { broaderIds: ["i"] });
  const db = concept("db", "Database P1", { broaderIds: ["p1"] });
  const support = concept("c2", "Customer", {
    projectId: "proj",
    broaderIds: ["i"],
  });
  const sales = concept("c1", "Customer", { altLabels: ["Client"] });

  it("keys owners", () => {
    expect(ownerKeyOf(incident)).toBe("organization");
    expect(ownerKeyOf(support)).toBe("project:proj");
    expect(ownerKeyOf({ projectId: null, departmentId: "d" })).toBe(
      "department:d",
    );
  });

  it("builds each owner's hierarchy by term", () => {
    const trees = conceptTrees([db, p2, support, p1, incident, sales]);
    const organization = trees.get("organization")!;
    expect(organization.map((n) => n.concept.prefLabel)).toEqual([
      "Customer",
      "Incident",
    ]);
    const under = organization[1]!.children;
    expect(under.map((n) => n.concept.prefLabel)).toEqual([
      "P1 incident",
      "P2 incident",
    ]);
    expect(under[0]!.children.map((n) => n.concept.prefLabel)).toEqual([
      "Database P1",
    ]);
    // A project's concept naming the organization's stays with its own owner.
    expect(trees.get("project:proj")!.map((n) => n.concept.resourceId)).toEqual(
      ["c2"],
    );
  });

  it("breaks a cycle at one of its links rather than losing its concepts", () => {
    const a = concept("a", "A", { broaderIds: ["b"] });
    const b = concept("b", "B", { broaderIds: ["a"] });
    const [top] = conceptTrees([a, b]).get("organization")!;
    expect(top!.concept.prefLabel).toBe("A");
    expect(top!.children.map((n) => n.concept.prefLabel)).toEqual(["B"]);
  });

  it("finds labels naming more than one concept", () => {
    expect(ambiguousLabels([incident, p1, support, sales])).toEqual([
      { label: "Customer", concepts: [support, sales] },
    ]);
    expect(
      ambiguousLabels([p1, concept("x", "sev-1")])[0]!.concepts,
    ).toHaveLength(2);
  });

  it("totals misses and finds broader concepts no longer there", () => {
    expect(
      missTotals([
        {
          label: "x",
          term: "X",
          projectId: null,
          count: 3,
          firstSeenAt: "",
          lastSeenAt: "",
        },
        {
          label: "x",
          term: "x",
          projectId: "p",
          count: 2,
          firstSeenAt: "",
          lastSeenAt: "",
        },
      ]),
    ).toEqual({ terms: 1, lookups: 5 });
    expect(danglingBroader([p1, db])).toEqual([p1]);
  });
});
