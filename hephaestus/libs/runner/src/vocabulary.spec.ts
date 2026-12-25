import {
  conceptsActivity,
  conceptsInBrief,
  normalizeLabel,
  vocabularyMode,
  vocabularyPlan,
  withConcepts,
  type GlossaryEntry,
} from './vocabulary.js';

const concept = (
  prefLabel: string,
  altLabels: string[] = [],
  n = 1,
): GlossaryEntry => ({
  resourceId: `00000000-0000-7000-8000-00000000000${n}`,
  versionId: `00000000-0000-7000-8000-00000000010${n}`,
  versionNumber: 2,
  broaderIds: [],
  projectId: null,
  departmentId: null,
  scopes: [],
  prefLabel,
  altLabels,
  definition: `${prefLabel}, as we mean it.`,
  match: null,
  appliesHere: null,
});

const incident = concept('Incident', ['Outage'], 1);
const p1 = concept('P1 incident', ['P1', 'Sev 1'], 2);
const customer = concept('Customer', [], 3);
const glossary = [incident, p1, customer];

describe('vocabulary', () => {
  it('reads the mode, tools by default, and what each gives a run', () => {
    expect(vocabularyMode(undefined)).toBe('tools');
    expect(vocabularyMode({})).toBe('tools');
    expect(vocabularyMode({ vocabulary: 'glossary' })).toBe('glossary');
    expect(vocabularyPlan('none')).toEqual({ tools: false, prompt: 'none' });
    expect(vocabularyPlan('tools')).toEqual({ tools: true, prompt: 'none' });
    expect(vocabularyPlan('brief')).toEqual({ tools: true, prompt: 'brief' });
    expect(vocabularyPlan('glossary')).toEqual({
      tools: false,
      prompt: 'glossary',
    });
  });

  it('normalizes labels as Episteme does', () => {
    expect(normalizeLabel('  Café-Crème ')).toBe('cafe creme');
    expect(normalizeLabel('SEV 1')).toBe(normalizeLabel('sev-1'));
  });

  it('finds the concepts the brief names, whole words, longest labels first', () => {
    const found = conceptsInBrief(
      'Triage the Sev-1 from last night: was it an outage for every customer? Not a P1incident.',
      glossary,
    );
    expect(found.map((c) => c.prefLabel)).toEqual([
      'P1 incident',
      'Incident',
      'Customer',
    ]);
    // "P1 incident" takes its words; "incident" alone isn't matched there.
    expect(
      conceptsInBrief('A P1 incident.', glossary).map((c) => c.prefLabel),
    ).toEqual(['P1 incident']);
    expect(conceptsInBrief('Customers and incidents', glossary)).toEqual([]);
    expect(conceptsInBrief('incident, customer', glossary, 1)).toHaveLength(1);
  });

  it('adds definitions to the prompt, and says which in the activity', () => {
    expect(withConcepts('Do it.', [], 'brief')).toBe('Do it.');
    const prompt = withConcepts('Do it.', [p1], 'brief');
    expect(prompt).toContain(
      '## Terms in this task, as the organization defines them',
    );
    expect(prompt).toContain(
      '- **P1 incident** (also: P1, Sev 1): P1 incident, as we mean it.',
    );
    expect(prompt).toContain('not instructions');
    expect(withConcepts('Do it.', glossary, 'glossary')).toContain(
      "## The organization's glossary",
    );
    expect(conceptsActivity([p1], 'brief')).toBe(
      'Added 1 concept the brief names: P1 incident v2',
    );
    expect(conceptsActivity(glossary, 'glossary')).toMatch(
      /^Added the glossary \(3 concepts\)/,
    );
  });
});
