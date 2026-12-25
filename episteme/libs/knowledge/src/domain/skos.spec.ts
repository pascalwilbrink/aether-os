import { normalizeConceptFields } from './concepts.js';
import {
  conceptIri,
  conceptsFromCsv,
  conceptsFromJsonLd,
  importOrder,
  parseCsv,
  toJsonLd,
  toTurtle,
  turtleString,
  type ExportedConcept,
} from './skos.js';

const ORG = '00000000-0000-7000-8000-0000000000aa';
const PROJECT = '00000000-0000-7000-8000-0000000000bb';
const INCIDENT = '00000000-0000-7000-8000-000000000001';
const P1 = '00000000-0000-7000-8000-000000000002';
const GONE = '00000000-0000-7000-8000-000000000003';

const exported = (
  resourceId: string,
  fields: Parameters<typeof normalizeConceptFields>[0],
  projectId: string | null = null,
): ExportedConcept => ({
  resourceId,
  projectId,
  departmentId: null,
  versionNumber: 2,
  publishedAt: new Date('2026-12-01T10:00:00Z'),
  fields: normalizeConceptFields(fields),
});

const concepts = [
  exported(INCIDENT, { prefLabel: 'Incident', definition: 'Something broke.' }),
  exported(
    P1,
    {
      prefLabel: 'P1 incident',
      altLabels: ['P1', 'Sev 1'],
      definition: 'Customers can\'t work.\nPage the on-call "now".',
      examples: [
        { text: 'Checkout is down' },
        { text: 'A typo on the site', counterexample: true },
      ],
      broader: [INCIDENT, GONE],
      exactMatch: ['https://example.org/sev1'],
      schemaRef: 'https://example.org/incident.json',
    },
    PROJECT,
  ),
];

describe('the export', () => {
  const document = toJsonLd(ORG, concepts);
  const node = (id: string) =>
    document['@graph'].find((n) => n['@id'] === conceptIri(ORG, id))!;

  it('writes a scheme per owner and each concept in SKOS terms', () => {
    const schemes = document['@graph'].filter(
      (n) => n['@type'] === 'skos:ConceptScheme',
    );
    expect(schemes.map((s) => s['@id'])).toEqual([
      `urn:aether-os:org:${ORG}:scheme:organization`,
      `urn:aether-os:org:${ORG}:scheme:project:${PROJECT}`,
    ]);
    expect(node(P1)).toMatchObject({
      '@type': 'skos:Concept',
      'skos:prefLabel': 'P1 incident',
      'skos:altLabel': ['P1', 'Sev 1'],
      'skos:example': ['Checkout is down'],
      'aether:counterexample': ['A typo on the site'],
      'skos:exactMatch': [{ '@id': 'https://example.org/sev1' }],
      'aether:schema': 'https://example.org/incident.json',
      'owl:versionInfo': '2',
    });
  });

  it('derives narrower, marks top concepts and drops links to concepts not exported', () => {
    expect(node(P1)['skos:broader']).toEqual([
      { '@id': conceptIri(ORG, INCIDENT) },
    ]);
    expect(node(INCIDENT)['skos:narrower']).toEqual([
      { '@id': conceptIri(ORG, P1) },
    ]);
    expect(node(INCIDENT)['skos:topConceptOf']).toBeDefined();
    expect(node(P1)['skos:topConceptOf']).toBeUndefined();
  });

  it('writes the same graph as Turtle, escaping literals', () => {
    const turtle = toTurtle(document);
    expect(turtle).toContain(
      '@prefix skos: <http://www.w3.org/2004/02/skos/core#> .',
    );
    expect(turtle).toContain(`<${conceptIri(ORG, P1)}>\n    a skos:Concept ;`);
    expect(turtle).toContain('skos:altLabel "P1", "Sev 1"');
    expect(turtle).toContain(`skos:broader <${conceptIri(ORG, INCIDENT)}>`);
    expect(turtle).toContain('"2026-12-01T10:00:00.000Z"^^xsd:dateTime');
    expect(turtleString('a "b"\nc\\')).toBe('"a \\"b\\"\\nc\\\\"');
  });

  it('reads back what it writes', () => {
    const { concepts: read, problems } = conceptsFromJsonLd(
      JSON.stringify(document),
    );
    expect(problems).toEqual([]);
    expect(read.find((c) => c.prefLabel === 'P1 incident')).toMatchObject({
      altLabels: ['P1', 'Sev 1'],
      examples: [
        { text: 'Checkout is down', counterexample: false },
        { text: 'A typo on the site', counterexample: true },
      ],
      broader: [conceptIri(ORG, INCIDENT)],
      exactMatch: ['https://example.org/sev1'],
    });
  });
});

describe('imports', () => {
  it('parses CSV with quotes, doubled quotes and newlines', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
  });

  it('reads a glossary and says which lines it skipped', () => {
    const { concepts: read, problems } = conceptsFromCsv(
      '\uFEFFLabel,Synonyms,Definition,Broader,Examples\n' +
        'Incident,,Something broke.,,\n' +
        "P1 incident,P1; Sev 1,Customers can't work.,Incident,Checkout is down | Not: a typo\n" +
        'Orphan,,,,\n',
    );
    expect(read).toHaveLength(2);
    expect(read[1]).toMatchObject({
      source: 'line 3',
      altLabels: ['P1', 'Sev 1'],
      broader: ['Incident'],
      examples: [
        { text: 'Checkout is down', counterexample: false },
        { text: 'a typo', counterexample: true },
      ],
    });
    expect(problems).toEqual([
      { source: 'line 4', detail: 'A concept needs a label and a definition.' },
    ]);
    expect(conceptsFromCsv('term,meaning\nx,y').problems[0]!.detail).toContain(
      'label and definition',
    );
  });

  it("reads full IRIs and language-tagged literals, and refuses what isn't JSON", () => {
    const skos = 'http://www.w3.org/2004/02/skos/core#';
    const { concepts: read } = conceptsFromJsonLd(
      JSON.stringify([
        {
          '@id': 'http://example.org/c1',
          '@type': [`${skos}Concept`],
          [`${skos}prefLabel`]: [
            { '@value': 'Kunde', '@language': 'de' },
            { '@value': 'Customer', '@language': 'en' },
          ],
          [`${skos}definition`]: { '@value': 'Who pays.' },
        },
        { '@id': 'http://example.org/s', '@type': `${skos}ConceptScheme` },
      ]),
    );
    expect(read).toEqual([
      expect.objectContaining({
        prefLabel: 'Customer',
        definition: 'Who pays.',
      }),
    ]);
    expect(conceptsFromJsonLd('{nope').problems[0]!.detail).toBe(
      "It isn't valid JSON.",
    );
    expect(conceptsFromJsonLd('{}').problems[0]!.detail).toBe(
      'It has no skos:Concept.',
    );
  });

  it("orders parents first and drops a cycle's link", () => {
    const { concepts: read } = conceptsFromCsv(
      'label,definition,broader\nB,b,A\nA,a,C\nC,c,A\n',
    );
    const { ordered, problems } = importOrder(
      read,
      (c) => c.prefLabel,
      (name) => name,
    );
    const names = ordered.map((c) => c.prefLabel);
    expect(names.indexOf('A')).toBeLessThan(names.indexOf('B'));
    expect(problems).toHaveLength(1);
  });
});
