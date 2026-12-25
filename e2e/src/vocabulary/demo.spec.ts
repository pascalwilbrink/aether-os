import { describe, expect, it } from 'vitest';

import { CASES, CONCEPTS, conceptsCsv, suiteCases } from './demo.ts';

describe('the vocabulary demo', () => {
  it('names only concepts it defines as broader, each term once', () => {
    const labels = CONCEPTS.map((concept) => concept.label.toLowerCase());
    expect(new Set(labels).size).toBe(labels.length);
    for (const concept of CONCEPTS) {
      if (concept.broader)
        expect(labels).toContain(concept.broader.toLowerCase());
      expect(concept.definition.length).toBeLessThanOrEqual(1000);
      // Episteme splits synonyms and examples on ; and |.
      for (const text of [
        ...(concept.synonyms ?? []),
        ...(concept.examples ?? []),
      ])
        expect(text).not.toMatch(/[;|]/);
    }
  });

  it('has vocabulary and control cases with unique keys Kriterion takes', () => {
    const keys = CASES.map((demo) => demo.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys)
      expect(key).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/);
    expect(
      keys.filter((key) => key.startsWith('vocabulary.')).length,
    ).toBeGreaterThanOrEqual(10);
    expect(
      keys.filter((key) => key.startsWith('control.')).length,
    ).toBeGreaterThanOrEqual(4);
    // Each evaluation is at most 100 tasks (Kriterion), at 5 repetitions too.
    expect(CASES.length * 5).toBeLessThanOrEqual(100);
  });

  it('writes the CSV Episteme imports, quoting what needs it', () => {
    const csv = conceptsCsv([
      {
        label: 'P1',
        definition: 'Tracking down, for "any" customer.',
        synonyms: ['Sev 1', 'P1 incident'],
        broader: 'Incident',
        examples: ['Yes.', 'Not: no.'],
      },
    ]);
    expect(csv).toBe(
      'label,definition,synonyms,broader,examples\nP1,"Tracking down, for ""any"" customer.",Sev 1; P1 incident,Incident,Yes. | Not: no.',
    );
    expect(conceptsCsv().split('\n')).toHaveLength(CONCEPTS.length + 1);
  });

  it('judges every case with the evaluator', () => {
    const [first] = suiteCases('e-1');
    expect(first!.acceptanceCriteria).toEqual([
      {
        key: 'answer',
        description: CASES[0]!.criterion,
        check: { type: 'judge', evaluatorId: 'e-1' },
      },
    ]);
  });
});
