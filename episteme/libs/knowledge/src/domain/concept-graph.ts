/**
 * A concept's neighbourhood (episteme/CLAUDE.md, Concepts, Lookup and the
 * API): the concepts reached from it through `broader`, the narrower ones
 * (derived: those naming a concept as broader) and `related`, up to a depth,
 * as nodes and edges. Pure: the caller passes the concepts it may read.
 */

export interface GraphConcept {
  id: string;
  prefLabel: string;
  definition: string;
  broader: readonly string[];
  related: readonly string[];
}

export interface ConceptGraph {
  rootId: string;
  /** Each concept once, with how many steps it is from the root. */
  nodes: {
    resourceId: string;
    prefLabel: string;
    definition: string;
    depth: number;
  }[];
  /**
   * `broader`: `from` names `to` as broader (so `to` is narrower's parent);
   * `related`: `from` names `to` as related. Each edge once, between nodes
   * in the graph.
   */
  edges: { from: string; to: string; kind: 'broader' | 'related' }[];
  /** Whether `maxNodes` stopped it before the depth was reached. */
  truncated: boolean;
}

export const MAX_GRAPH_DEPTH = 3;
export const MAX_GRAPH_NODES = 100;

/**
 * Breadth first from the root, `depth` steps (1 to 3) in any direction,
 * through readable concepts only (a link to one the caller can't read is
 * left out), stopping at `maxNodes`.
 */
export function neighbourhood(
  rootId: string,
  concepts: readonly GraphConcept[],
  depth: number,
  maxNodes = MAX_GRAPH_NODES,
): ConceptGraph | null {
  const byId = new Map(concepts.map((concept) => [concept.id, concept]));
  const root = byId.get(rootId);
  if (!root) return null;
  const narrower = new Map<string, string[]>();
  for (const concept of concepts) {
    for (const parent of concept.broader) {
      narrower.set(parent, [...(narrower.get(parent) ?? []), concept.id]);
    }
  }
  const relatedTo = new Map<string, string[]>();
  for (const concept of concepts) {
    for (const other of concept.related) {
      relatedTo.set(other, [...(relatedTo.get(other) ?? []), concept.id]);
    }
  }
  const steps = Math.min(Math.max(depth, 1), MAX_GRAPH_DEPTH);
  const depthOf = new Map<string, number>([[rootId, 0]]);
  let frontier = [rootId];
  let truncated = false;
  for (let step = 1; step <= steps && frontier.length > 0; step++) {
    const next: string[] = [];
    for (const id of frontier) {
      const concept = byId.get(id)!;
      const around = [
        ...concept.broader,
        ...(narrower.get(id) ?? []),
        ...concept.related,
        ...(relatedTo.get(id) ?? []),
      ];
      for (const neighbour of around) {
        if (depthOf.has(neighbour) || !byId.has(neighbour)) continue;
        if (depthOf.size >= maxNodes) {
          truncated = true;
          continue;
        }
        depthOf.set(neighbour, step);
        next.push(neighbour);
      }
    }
    frontier = next;
  }
  const nodes = [...depthOf].map(([id, at]) => {
    const concept = byId.get(id)!;
    return {
      resourceId: id,
      prefLabel: concept.prefLabel,
      definition: concept.definition,
      depth: at,
    };
  });
  const seen = new Set<string>();
  const edges: ConceptGraph['edges'] = [];
  for (const [id] of depthOf) {
    const concept = byId.get(id)!;
    for (const [kind, targets] of [
      ['broader', concept.broader],
      ['related', concept.related],
    ] as const) {
      for (const to of targets) {
        const key = `${kind}:${id}:${to}`;
        if (!depthOf.has(to) || seen.has(key)) continue;
        seen.add(key);
        edges.push({ from: id, to, kind });
      }
    }
  }
  return { rootId, nodes, edges, truncated };
}
