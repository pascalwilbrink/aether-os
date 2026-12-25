/**
 * Concepts in and out of SKOS (episteme/CLAUDE.md, Concepts: no RDF store,
 * SKOS's model): the export as JSON-LD with SKOS terms and as Turtle written
 * from the same graph, and the imports' parsers (a CSV glossary; SKOS in
 * JSON-LD as the export writes it). Pure.
 */
import type { ConceptFields } from './concepts.js';

export const SKOS = 'http://www.w3.org/2004/02/skos/core#';
/** Aether-os's own terms, for what SKOS has no word for. */
export const AETHER = 'urn:aether-os:vocab#';

export interface ExportedConcept {
  resourceId: string;
  projectId: string | null;
  departmentId: string | null;
  versionNumber: number;
  publishedAt: Date | null;
  fields: ConceptFields;
}

export const conceptIri = (organizationId: string, resourceId: string) =>
  `urn:aether-os:org:${organizationId}:concept:${resourceId}`;

/** One scheme per owner: the organization, a project, a department. */
export const schemeIri = (
  organizationId: string,
  owner: { projectId: string | null; departmentId: string | null },
) =>
  `urn:aether-os:org:${organizationId}:scheme:${
    owner.projectId
      ? `project:${owner.projectId}`
      : owner.departmentId
        ? `department:${owner.departmentId}`
        : 'organization'
  }`;

const schemeLabel = (owner: {
  projectId: string | null;
  departmentId: string | null;
}) =>
  owner.projectId
    ? `The concepts of project ${owner.projectId}`
    : owner.departmentId
      ? `The concepts of department ${owner.departmentId}`
      : "The organization's concepts";

type Node = Record<string, unknown>;
const ref = (iri: string) => ({ '@id': iri });

/**
 * The concepts as a JSON-LD document: a `skos:ConceptScheme` per owner, each
 * concept in its scheme (top concepts: those without a broader one in the
 * export), labels, definition, examples (counterexamples as
 * `aether:counterexample`), broader, the derived narrower, related, matches
 * and the schema of its data. Links to concepts not exported are left out.
 */
export function toJsonLd(
  organizationId: string,
  concepts: readonly ExportedConcept[],
): { '@context': Record<string, string>; '@graph': Node[] } {
  const exported = new Set(concepts.map((concept) => concept.resourceId));
  const iri = (id: string) => conceptIri(organizationId, id);
  const narrower = new Map<string, string[]>();
  for (const concept of concepts) {
    for (const parent of concept.fields.broader) {
      if (!exported.has(parent)) continue;
      narrower.set(parent, [
        ...(narrower.get(parent) ?? []),
        concept.resourceId,
      ]);
    }
  }
  const schemes = new Map<string, Node>();
  const graph: Node[] = [];
  for (const concept of concepts) {
    const scheme = schemeIri(organizationId, concept);
    if (!schemes.has(scheme)) {
      schemes.set(scheme, {
        '@id': scheme,
        '@type': 'skos:ConceptScheme',
        'skos:prefLabel': schemeLabel(concept),
      });
    }
    const { fields } = concept;
    const broader = fields.broader.filter((id) => exported.has(id));
    const node: Node = {
      '@id': iri(concept.resourceId),
      '@type': 'skos:Concept',
      'skos:inScheme': ref(scheme),
      'skos:prefLabel': fields.prefLabel,
      'skos:definition': fields.definition,
      'owl:versionInfo': String(concept.versionNumber),
    };
    if (broader.length === 0) node['skos:topConceptOf'] = ref(scheme);
    const lists: [string, unknown[]][] = [
      ['skos:altLabel', fields.altLabels],
      ['skos:hiddenLabel', fields.hiddenLabels],
      [
        'skos:example',
        fields.examples.filter((e) => !e.counterexample).map((e) => e.text),
      ],
      [
        'aether:counterexample',
        fields.examples.filter((e) => e.counterexample).map((e) => e.text),
      ],
      ['skos:broader', broader.map((id) => ref(iri(id)))],
      [
        'skos:narrower',
        (narrower.get(concept.resourceId) ?? []).map((id) => ref(iri(id))),
      ],
      [
        'skos:related',
        fields.related
          .filter((id) => exported.has(id))
          .map((id) => ref(iri(id))),
      ],
      ['skos:exactMatch', fields.exactMatch.map(ref)],
      ['skos:closeMatch', fields.closeMatch.map(ref)],
    ];
    for (const [key, values] of lists) {
      if (values.length > 0) node[key] = values;
    }
    if (fields.schemaRef) node['aether:schema'] = fields.schemaRef;
    if (concept.publishedAt) {
      node['dct:modified'] = {
        '@value': concept.publishedAt.toISOString(),
        '@type': 'xsd:dateTime',
      };
    }
    graph.push(node);
  }
  return {
    '@context': {
      skos: SKOS,
      dct: 'http://purl.org/dc/terms/',
      owl: 'http://www.w3.org/2002/07/owl#',
      xsd: 'http://www.w3.org/2001/XMLSchema#',
      aether: AETHER,
    },
    '@graph': [...schemes.values(), ...graph],
  };
}

const PREFIXES: Record<string, string> = {
  skos: SKOS,
  dct: 'http://purl.org/dc/terms/',
  owl: 'http://www.w3.org/2002/07/owl#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  aether: AETHER,
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
};

/** A Turtle string literal. */
export function turtleString(text: string): string {
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
  return `"${escaped}"`;
}

const turtleIri = (iri: string) =>
  `<${iri.replace(/[<>"{}|^`\\\s]/g, encodeURIComponent)}>`;

function turtleValue(value: unknown): string {
  if (typeof value === 'string') return turtleString(value);
  const node = value as { '@id'?: string; '@value'?: string; '@type'?: string };
  if (node['@id']) return turtleIri(node['@id']);
  const type = node['@type'] ?? '';
  return `${turtleString(node['@value'] ?? '')}^^${type}`;
}

/** The JSON-LD document `toJsonLd` writes, as Turtle. */
export function toTurtle(document: ReturnType<typeof toJsonLd>): string {
  const lines = Object.entries(PREFIXES).map(
    ([prefix, iri]) => `@prefix ${prefix}: <${iri}> .`,
  );
  for (const node of document['@graph']) {
    const statements: string[] = [`a ${String(node['@type'])}`];
    for (const [key, raw] of Object.entries(node)) {
      if (key.startsWith('@')) continue;
      const values = Array.isArray(raw) ? raw : [raw];
      statements.push(`${key} ${values.map(turtleValue).join(', ')}`);
    }
    lines.push(
      '',
      `${turtleIri(String(node['@id']))}\n    ${statements.join(' ;\n    ')} .`,
    );
  }
  return `${lines.join('\n')}\n`;
}

// ---------- imports ----------

/** A concept as an import gives it: broader named by label. */
export interface ImportedConcept {
  /** Where it came from: the CSV's line, or the JSON-LD node's `@id`. */
  source: string;
  prefLabel: string;
  altLabels: string[];
  hiddenLabels: string[];
  definition: string;
  examples: { text: string; counterexample: boolean }[];
  /** Broader concepts by label (CSV), or by the import's `@id`s (JSON-LD). */
  broader: string[];
  exactMatch: string[];
  closeMatch: string[];
}

export interface ImportProblem {
  source: string;
  detail: string;
}

/** RFC 4180: quoted fields, doubled quotes, newlines inside quotes. */
export function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const text = content.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

const listOf = (cell: string | undefined) =>
  (cell ?? '')
    .split(/[;|]/)
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * A glossary as CSV with a header row: `label` and `definition` required,
 * `synonyms` and `broader` (labels, separated by `;` or `|`), `examples`
 * (`Not:` before a counterexample) optional; other columns are ignored.
 */
export function conceptsFromCsv(content: string): {
  concepts: ImportedConcept[];
  problems: ImportProblem[];
} {
  const rows = parseCsv(content);
  const [header, ...body] = rows;
  if (!header) {
    return {
      concepts: [],
      problems: [{ source: 'line 1', detail: 'The file is empty.' }],
    };
  }
  const column = new Map(
    header.map((name, index) => [name.trim().toLowerCase(), index]),
  );
  const missing = ['label', 'definition'].filter((name) => !column.has(name));
  if (missing.length > 0) {
    return {
      concepts: [],
      problems: [
        {
          source: 'line 1',
          detail: `The header needs a column named ${missing.join(' and ')}.`,
        },
      ],
    };
  }
  const cell = (cells: string[], name: string) => {
    const index = column.get(name);
    return index === undefined ? undefined : cells[index]?.trim();
  };
  const concepts: ImportedConcept[] = [];
  const problems: ImportProblem[] = [];
  body.forEach((cells, index) => {
    const source = `line ${index + 2}`;
    const prefLabel = cell(cells, 'label') ?? '';
    const definition = cell(cells, 'definition') ?? '';
    if (!prefLabel || !definition) {
      problems.push({
        source,
        detail: 'A concept needs a label and a definition.',
      });
      return;
    }
    concepts.push({
      source,
      prefLabel,
      altLabels: listOf(cell(cells, 'synonyms')),
      hiddenLabels: [],
      definition,
      examples: listOf(cell(cells, 'examples')).map((text) =>
        /^not:\s*/i.test(text)
          ? { text: text.replace(/^not:\s*/i, ''), counterexample: true }
          : { text, counterexample: false },
      ),
      broader: listOf(cell(cells, 'broader')),
      exactMatch: [],
      closeMatch: [],
    });
  });
  return { concepts, problems };
}

/** A property's values in a JSON-LD node, by its `skos:`/`aether:` name or full IRI. */
function valuesOf(node: Record<string, unknown>, name: string): unknown[] {
  const [prefix, local] = name.split(':');
  const full = `${PREFIXES[prefix!]}${local}`;
  const raw = node[name] ?? node[full] ?? node[local!];
  if (raw === undefined || raw === null) return [];
  return Array.isArray(raw) ? raw : [raw];
}

/** Literals as text; language-tagged ones keep the English or untagged ones first. */
function texts(values: unknown[]): string[] {
  const literals = values.flatMap((value) => {
    if (typeof value === 'string') return [{ text: value, language: '' }];
    if (value && typeof value === 'object' && '@value' in value) {
      const literal = value as { '@value': unknown; '@language'?: string };
      return [
        {
          text: String(literal['@value']),
          language: literal['@language'] ?? '',
        },
      ];
    }
    return [];
  });
  const preferred = literals.filter(
    (l) => !l.language || /^en\b/i.test(l.language),
  );
  return (preferred.length > 0 ? preferred : literals)
    .map((l) => l.text.trim())
    .filter(Boolean);
}

const ids = (values: unknown[]) =>
  values.flatMap((value) =>
    typeof value === 'string'
      ? [value]
      : value && typeof value === 'object' && '@id' in value
        ? [String((value as { '@id': unknown })['@id'])]
        : [],
  );

const isConcept = (node: Record<string, unknown>) =>
  ids(valuesOf(node, 'rdf:type'))
    .concat(texts(valuesOf(node, 'rdf:type')))
    .concat([node['@type']].flat().map(String))
    .some(
      (type) =>
        type === 'skos:Concept' ||
        type === `${SKOS}Concept` ||
        type === 'Concept',
    );

/**
 * SKOS concepts from a JSON-LD document (`@graph`, or an array of nodes),
 * written with `skos:` terms or full IRIs, as the export writes them; no
 * remote contexts are fetched. Broader concepts are named by their `@id`.
 */
export function conceptsFromJsonLd(content: string): {
  concepts: ImportedConcept[];
  problems: ImportProblem[];
} {
  let document: unknown;
  try {
    document = JSON.parse(content);
  } catch {
    return {
      concepts: [],
      problems: [{ source: 'document', detail: "It isn't valid JSON." }],
    };
  }
  const nodes = (
    Array.isArray(document)
      ? document
      : Array.isArray((document as { '@graph'?: unknown })?.['@graph'])
        ? (document as { '@graph': unknown[] })['@graph']
        : [document]
  ).filter(
    (node): node is Record<string, unknown> =>
      !!node && typeof node === 'object',
  );
  const concepts: ImportedConcept[] = [];
  const problems: ImportProblem[] = [];
  nodes.filter(isConcept).forEach((node, index) => {
    const source =
      typeof node['@id'] === 'string' ? node['@id'] : `node ${index + 1}`;
    const [prefLabel] = texts(valuesOf(node, 'skos:prefLabel'));
    const [definition] = texts(valuesOf(node, 'skos:definition'));
    if (!prefLabel || !definition) {
      problems.push({
        source,
        detail: 'A concept needs a skos:prefLabel and a skos:definition.',
      });
      return;
    }
    concepts.push({
      source,
      prefLabel,
      altLabels: texts(valuesOf(node, 'skos:altLabel')),
      hiddenLabels: texts(valuesOf(node, 'skos:hiddenLabel')),
      definition,
      examples: [
        ...texts(valuesOf(node, 'skos:example')).map((text) => ({
          text,
          counterexample: false,
        })),
        ...texts(valuesOf(node, 'aether:counterexample')).map((text) => ({
          text,
          counterexample: true,
        })),
      ],
      broader: ids(valuesOf(node, 'skos:broader')),
      exactMatch: ids(valuesOf(node, 'skos:exactMatch')),
      closeMatch: ids(valuesOf(node, 'skos:closeMatch')),
    });
  });
  if (concepts.length === 0 && problems.length === 0) {
    problems.push({ source: 'document', detail: 'It has no skos:Concept.' });
  }
  return { concepts, problems };
}

/**
 * The import's concepts in an order where each comes after the ones it
 * names as broader (within the import); a cycle's links are dropped, with a
 * problem.
 */
export function importOrder(
  concepts: readonly ImportedConcept[],
  keyOf: (concept: ImportedConcept) => string,
  broaderKey: (name: string) => string,
): { ordered: ImportedConcept[]; problems: ImportProblem[] } {
  const byKey = new Map(concepts.map((concept) => [keyOf(concept), concept]));
  const state = new Map<string, 'visiting' | 'done'>();
  const ordered: ImportedConcept[] = [];
  const problems: ImportProblem[] = [];
  const visit = (concept: ImportedConcept) => {
    const key = keyOf(concept);
    if (state.get(key) === 'done') return;
    state.set(key, 'visiting');
    for (const name of concept.broader) {
      const parent = byKey.get(broaderKey(name));
      if (!parent) continue;
      if (state.get(keyOf(parent)) === 'visiting') {
        problems.push({
          source: concept.source,
          detail: `Its broader concept ${name} leads back to it; that link is left out.`,
        });
        concept.broader = concept.broader.filter((other) => other !== name);
        continue;
      }
      visit(parent);
    }
    state.set(key, 'done');
    ordered.push(concept);
  };
  concepts.forEach(visit);
  return { ordered, problems };
}
