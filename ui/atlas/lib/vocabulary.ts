import type { ConceptMiss, ConceptSummary } from "./api/episteme";

/**
 * The Vocabulary page's logic (`../../episteme/CLAUDE.md`, Concepts, Atlas):
 * concepts by owner as a hierarchy, labels that name more than one concept,
 * and the terms agents looked up without a match.
 */

export type OwnerKey = string; // "organization", "project:<id>", "department:<id>"

export const ownerKeyOf = (
  concept: Pick<ConceptSummary, "projectId" | "departmentId">,
) =>
  concept.projectId
    ? `project:${concept.projectId}`
    : concept.departmentId
      ? `department:${concept.departmentId}`
      : "organization";

export interface ConceptNode {
  concept: ConceptSummary;
  children: ConceptNode[];
}

/**
 * Each owner's concepts as trees: a concept under its first broader concept
 * of the same owner (narrower ones of an organization's concept owned by a
 * project stay at their own owner's top), each once (a cycle is broken at
 * one of its links), by term.
 */
export function conceptTrees(
  concepts: readonly ConceptSummary[],
): Map<OwnerKey, ConceptNode[]> {
  const byId = new Map(concepts.map((c) => [c.resourceId, c]));
  const nodes = new Map(
    concepts.map((c) => [
      c.resourceId,
      { concept: c, children: [] as ConceptNode[] },
    ]),
  );
  const parentOf = new Map<string, string>();
  for (const concept of concepts) {
    const parent = concept.broaderIds.find(
      (id) => byId.has(id) && ownerKeyOf(byId.get(id)!) === ownerKeyOf(concept),
    );
    if (parent) parentOf.set(concept.resourceId, parent);
  }
  // A chain of parents that comes back to where it started loses one link.
  const inCycle = (id: string) => {
    const seen = new Set([id]);
    for (let at = parentOf.get(id); at; at = parentOf.get(at)) {
      if (seen.has(at)) return true;
      seen.add(at);
    }
    return false;
  };
  for (const id of [...parentOf.keys()]) if (inCycle(id)) parentOf.delete(id);
  const trees = new Map<OwnerKey, ConceptNode[]>();
  const byTerm = (a: ConceptNode, b: ConceptNode) =>
    a.concept.prefLabel.localeCompare(b.concept.prefLabel);
  for (const concept of concepts) {
    const node = nodes.get(concept.resourceId)!;
    const parent = parentOf.get(concept.resourceId);
    if (parent) nodes.get(parent)!.children.push(node);
    else {
      const key = ownerKeyOf(concept);
      trees.set(key, [...(trees.get(key) ?? []), node]);
    }
  }
  for (const node of nodes.values()) node.children.sort(byTerm);
  for (const roots of trees.values()) roots.sort(byTerm);
  return trees;
}

/** As Episteme compares labels: accents and case dropped, punctuation to spaces. */
export const normalizeLabel = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export interface AmbiguousLabel {
  label: string;
  concepts: ConceptSummary[];
}

/**
 * Labels (terms and other labels) that name more than one published
 * concept: lookup returns them all, ranked by where the agent works, so
 * each needs scopes or owners that tell them apart. The most named first.
 */
export function ambiguousLabels(
  concepts: readonly ConceptSummary[],
): AmbiguousLabel[] {
  const named = new Map<
    string,
    { label: string; concepts: Map<string, ConceptSummary> }
  >();
  for (const concept of concepts) {
    for (const label of [concept.prefLabel, ...concept.altLabels]) {
      const key = normalizeLabel(label);
      if (!key) continue;
      const entry = named.get(key) ?? { label, concepts: new Map() };
      entry.concepts.set(concept.resourceId, concept);
      named.set(key, entry);
    }
  }
  return [...named.values()]
    .filter((entry) => entry.concepts.size > 1)
    .map((entry) => ({
      label: entry.label,
      concepts: [...entry.concepts.values()],
    }))
    .sort(
      (a, b) =>
        b.concepts.length - a.concepts.length || a.label.localeCompare(b.label),
    );
}

/** How many lookups the misses add up to, and the distinct terms. */
export function missTotals(misses: readonly ConceptMiss[]): {
  terms: number;
  lookups: number;
} {
  return {
    terms: new Set(misses.map((miss) => miss.label)).size,
    lookups: misses.reduce((sum, miss) => sum + miss.count, 0),
  };
}

/** Concepts whose broader concepts the caller can't see any more (archived, or never readable). */
export function danglingBroader(
  concepts: readonly ConceptSummary[],
): ConceptSummary[] {
  const ids = new Set(concepts.map((c) => c.resourceId));
  return concepts.filter((c) => c.broaderIds.some((id) => !ids.has(id)));
}
