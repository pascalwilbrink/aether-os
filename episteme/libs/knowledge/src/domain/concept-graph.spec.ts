import { neighbourhood, type GraphConcept } from './concept-graph.js';

const concept = (
  id: string,
  broader: string[] = [],
  related: string[] = [],
): GraphConcept => ({
  id,
  prefLabel: id.toUpperCase(),
  definition: `${id}.`,
  broader,
  related,
});

// incident ← p1 ← p1-db; p1 related outage; outage ← partial
const concepts = [
  concept('incident'),
  concept('p1', ['incident'], ['outage']),
  concept('p1-db', ['p1']),
  concept('outage'),
  concept('partial', ['outage']),
];

describe('neighbourhood', () => {
  it('goes one step up, down and across', () => {
    const graph = neighbourhood('p1', concepts, 1)!;
    expect(graph.nodes.map((n) => [n.resourceId, n.depth])).toEqual([
      ['p1', 0],
      ['incident', 1],
      ['p1-db', 1],
      ['outage', 1],
    ]);
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { from: 'p1', to: 'incident', kind: 'broader' },
        { from: 'p1-db', to: 'p1', kind: 'broader' },
        { from: 'p1', to: 'outage', kind: 'related' },
      ]),
    );
    expect(graph.edges).toHaveLength(3);
    expect(graph.truncated).toBe(false);
  });

  it('reaches further with more depth, and finds related links pointing at it', () => {
    expect(
      neighbourhood('p1', concepts, 2)!.nodes.map((n) => n.resourceId),
    ).toContain('partial');
    expect(
      neighbourhood('outage', concepts, 1)!.nodes.map((n) => n.resourceId),
    ).toEqual(['outage', 'partial', 'p1']);
  });

  it('caps the depth and the nodes, and leaves unreadable concepts out', () => {
    expect(neighbourhood('p1', concepts, 9)!.nodes).toHaveLength(5);
    const capped = neighbourhood('p1', concepts, 3, 2)!;
    expect(capped.nodes).toHaveLength(2);
    expect(capped.truncated).toBe(true);
    const withoutIncident = concepts.filter((c) => c.id !== 'incident');
    expect(
      neighbourhood('p1', withoutIncident, 1)!.edges.some(
        (e) => e.to === 'incident',
      ),
    ).toBe(false);
    expect(neighbourhood('incident', withoutIncident, 1)).toBeNull();
  });
});
