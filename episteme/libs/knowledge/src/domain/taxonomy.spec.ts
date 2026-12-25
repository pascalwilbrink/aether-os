import { describe, expect, it } from 'vitest';

import {
  categoryName,
  checkMetadata,
  fieldProblems,
  normalizeFields,
  type MetadataField,
} from './taxonomy.js';

const fields: MetadataField[] = normalizeFields([
  {
    key: 'effectiveFrom',
    label: 'Effective from',
    type: 'date',
    required: true,
  },
  { key: 'regulation', label: 'Regulation', type: 'text' },
  {
    key: 'risk',
    label: 'Risk',
    type: 'select',
    options: ['low', ' high ', 'low'],
  },
  { key: 'reviewed', label: 'Reviewed', type: 'boolean' },
  { key: 'score', label: 'Score', type: 'number' },
  { key: 'source', label: 'Source', type: 'url' },
]);

describe('taxonomy', () => {
  it('normalizes category names', () => {
    expect(categoryName('  Human   resources ')).toBe('Human resources');
  });

  it('normalizes fields: options only on a select, deduplicated', () => {
    expect(fields[2].options).toEqual(['low', 'high']);
    expect(fields[0].options).toBeNull();
    expect(fields[1].required).toBe(false);
  });

  it('finds problems in a schema', () => {
    const bad = normalizeFields([
      { key: 'a', label: 'A', type: 'text' },
      { key: 'a', label: ' ', type: 'select' },
    ]);
    const given = [{ options: ['x'] }, {}];
    expect(fieldProblems(bad, given).map((p) => p.pointer)).toEqual([
      '/fields/0/options',
      '/fields/1/key',
      '/fields/1/label',
      '/fields/1/options',
    ]);
    expect(fieldProblems(fields)).toEqual([]);
  });

  it('accepts and stores valid metadata', () => {
    const result = checkMetadata(fields, {
      effectiveFrom: '2027-01-01',
      regulation: '  GDPR art. 30 ',
      risk: 'high',
      reviewed: false,
      score: 3.5,
      source: 'https://example.com/a',
    });
    expect(result.problems).toEqual([]);
    expect(result.metadata).toEqual({
      effectiveFrom: '2027-01-01',
      regulation: 'GDPR art. 30',
      risk: 'high',
      reviewed: false,
      score: 3.5,
      source: 'https://example.com/a',
    });
  });

  it('points at every wrong value', () => {
    const result = checkMetadata(fields, {
      effectiveFrom: '2027-02-30',
      risk: 'medium',
      reviewed: 'yes',
      score: 'ten',
      source: 'javascript:alert(1)',
      other: 1,
    });
    expect(result.problems.map((p) => p.pointer).sort()).toEqual([
      '/metadata/effectiveFrom',
      '/metadata/other',
      '/metadata/reviewed',
      '/metadata/risk',
      '/metadata/score',
      '/metadata/source',
    ]);
  });

  it('requires required fields and drops empty text', () => {
    const result = checkMetadata(fields, { regulation: '  ' });
    expect(result.problems).toEqual([
      {
        pointer: '/metadata/effectiveFrom',
        detail: 'Effective from is required.',
      },
    ]);
    expect(result.metadata).toEqual({});
  });

  it('refuses any metadata for a type without a schema', () => {
    expect(checkMetadata([], { a: 'b' }).problems).toHaveLength(1);
    expect(checkMetadata([], {})).toEqual({ metadata: {}, problems: [] });
  });
});
