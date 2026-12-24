import type { Scope } from './stewardship.js';

/** A concept version's fields (episteme/CLAUDE.md, Concepts), as stored. */
export interface ConceptFields {
  prefLabel: string;
  altLabels: string[];
  hiddenLabels: string[];
  definition: string;
  examples: { text: string; counterexample: boolean }[];
  broader: string[];
  related: string[];
  exactMatch: string[];
  closeMatch: string[];
  schemaRef: string | null;
}

/** The knowledge types whose versions carry fields. */
export const TYPES_WITH_FIELDS = new Set<string>(['concept']);

export function hasFields(knowledgeType: string): boolean {
  return TYPES_WITH_FIELDS.has(knowledgeType);
}

const label = (text: string) => text.replace(/\s+/g, ' ').trim();

const uniqueLabels = (labels: readonly string[] | undefined) => {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const text of (labels ?? []).map(label)) {
    const key = normalizeLabel(text);
    if (!text || seen.has(key)) continue;
    seen.add(key);
    kept.push(text);
  }
  return kept;
};

/**
 * Fields as stored: every list present, labels trimmed and each once (the
 * preferred label left out of the others), IDs each once, in the order
 * given; so the same meaning always has the same checksum.
 */
export function normalizeConceptFields(fields: {
  prefLabel: string;
  altLabels?: readonly string[];
  hiddenLabels?: readonly string[];
  definition: string;
  examples?: readonly { text: string; counterexample?: boolean }[];
  broader?: readonly string[];
  related?: readonly string[];
  exactMatch?: readonly string[];
  closeMatch?: readonly string[];
  schemaRef?: string | null;
}): ConceptFields {
  const prefLabel = label(fields.prefLabel);
  const pref = normalizeLabel(prefLabel);
  const altLabels = uniqueLabels(fields.altLabels).filter(
    (text) => normalizeLabel(text) !== pref,
  );
  const shown = new Set([pref, ...altLabels.map(normalizeLabel)]);
  return {
    prefLabel,
    altLabels,
    hiddenLabels: uniqueLabels(fields.hiddenLabels).filter(
      (text) => !shown.has(normalizeLabel(text)),
    ),
    definition: fields.definition.trim(),
    examples: (fields.examples ?? []).map((example) => ({
      text: example.text.trim(),
      counterexample: example.counterexample ?? false,
    })),
    broader: [...new Set(fields.broader ?? [])],
    related: [...new Set(fields.related ?? [])],
    exactMatch: [...new Set(fields.exactMatch ?? [])],
    closeMatch: [...new Set(fields.closeMatch ?? [])],
    schemaRef: fields.schemaRef?.trim() || null,
  };
}

/** A label for lookup: lowercase, accents and punctuation runs ignored. */
export function normalizeLabel(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Every label lookup matches (preferred, other and hidden), normalized, each once. */
export function lookupLabels(fields: ConceptFields): string[] {
  return [
    ...new Set(
      [fields.prefLabel, ...fields.altLabels, ...fields.hiddenLabels].map(
        normalizeLabel,
      ),
    ),
  ];
}

export type ConceptMatch = 'prefLabel' | 'altLabel' | 'hiddenLabel';

/** Which of the concept's labels the term is, or null. */
export function matchOf(
  fields: ConceptFields,
  term: string,
): ConceptMatch | null {
  const key = normalizeLabel(term);
  if (normalizeLabel(fields.prefLabel) === key) return 'prefLabel';
  if (fields.altLabels.some((text) => normalizeLabel(text) === key))
    return 'altLabel';
  if (fields.hiddenLabels.some((text) => normalizeLabel(text) === key))
    return 'hiddenLabel';
  return null;
}

/** Problems with the fields on their own (references are checked on submit). */
export function conceptFieldProblems(
  resourceId: string,
  fields: ConceptFields,
): { pointer: string; detail: string }[] {
  const problems: { pointer: string; detail: string }[] = [];
  if (!fields.prefLabel || !normalizeLabel(fields.prefLabel)) {
    problems.push({
      pointer: '/fields/prefLabel',
      detail: 'The preferred label needs a letter or a digit.',
    });
  }
  if (!fields.definition) {
    problems.push({
      pointer: '/fields/definition',
      detail: 'A concept needs a definition.',
    });
  }
  if (fields.broader.includes(resourceId)) {
    problems.push({
      pointer: '/fields/broader',
      detail: "A concept can't be broader than itself.",
    });
  }
  if (fields.related.includes(resourceId)) {
    problems.push({
      pointer: '/fields/related',
      detail: "A concept can't be related to itself.",
    });
  }
  return problems;
}

/**
 * Whether naming `broader` from `resourceId` makes a cycle, given each
 * published concept's broader concepts (`broaderOf`).
 */
export function makesCycle(
  resourceId: string,
  broader: readonly string[],
  broaderOf: ReadonlyMap<string, readonly string[]>,
): boolean {
  const seen = new Set<string>();
  const queue = [...broader];
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (next === resourceId) return true;
    if (seen.has(next)) continue;
    seen.add(next);
    queue.push(...(broaderOf.get(next) ?? []));
  }
  return false;
}

export interface ConceptOwner {
  projectId: string | null;
  departmentId: string | null;
}

/**
 * Whether a concept owned by `owner` may name one owned by `named`: the
 * same owner, or the organization's.
 */
export function canName(owner: ConceptOwner, named: ConceptOwner): boolean {
  if (!named.projectId && !named.departmentId) return true;
  return (
    owner.projectId === named.projectId &&
    owner.departmentId === named.departmentId
  );
}

/**
 * Whether two concepts of the same owner apply in overlapping places: no
 * scopes means wherever the owner is, so it overlaps everything.
 */
export function scopesOverlap(
  a: readonly Scope[],
  b: readonly Scope[],
): boolean {
  if (a.length === 0 || b.length === 0) return true;
  const keys = new Set(a.map((scope) => `${scope.type}:${scope.id}`));
  return b.some((scope) => keys.has(`${scope.type}:${scope.id}`));
}

/**
 * Whether a concept applies in the context (a project or a department):
 * owned there, scoped there, or the organization's without scopes.
 */
export function appliesIn(
  concept: ConceptOwner & { scopes: readonly Scope[] },
  context: { projectId?: string; departmentId?: string },
): boolean {
  const { projectId, departmentId } = context;
  if (projectId && concept.projectId === projectId) return true;
  if (departmentId && concept.departmentId === departmentId) return true;
  if (
    concept.scopes.some(
      (scope) =>
        (scope.type === 'project' && scope.id === projectId) ||
        (scope.type === 'department' && scope.id === departmentId),
    )
  ) {
    return true;
  }
  return (
    !concept.projectId && !concept.departmentId && concept.scopes.length === 0
  );
}

/** How specific the owner is, for ranking: a project's, a department's, then the organization's. */
export function ownerRank(concept: ConceptOwner): number {
  if (concept.projectId) return 0;
  if (concept.departmentId) return 1;
  return 2;
}
