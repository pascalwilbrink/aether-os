import {
  appliesIn,
  canName,
  conceptFieldProblems,
  lookupLabels,
  makesCycle,
  matchOf,
  normalizeConceptFields,
  normalizeLabel,
  scopesOverlap,
} from './concepts.js';

const ID = '00000000-0000-7000-8000-000000000001';
const OTHER = '00000000-0000-7000-8000-000000000002';

describe('concepts', () => {
  it('normalizes labels for lookup', () => {
    expect(normalizeLabel('  Café  Crème ')).toBe('cafe creme');
    expect(normalizeLabel('P1-Incident')).toBe('p1 incident');
    expect(normalizeLabel('SEV 1')).toBe(normalizeLabel('sev-1'));
  });

  it('normalizes fields: labels once, lists present', () => {
    const fields = normalizeConceptFields({
      prefLabel: ' P1  incident ',
      altLabels: ['P1', 'p1', 'p1 incident', 'Sev 1'],
      hiddenLabels: ['sev1', 'SEV 1'],
      definition: ' An outage. ',
      broader: [OTHER, OTHER],
    });
    expect(fields).toEqual({
      prefLabel: 'P1 incident',
      altLabels: ['P1', 'Sev 1'],
      hiddenLabels: ['sev1'],
      definition: 'An outage.',
      examples: [],
      broader: [OTHER],
      related: [],
      exactMatch: [],
      closeMatch: [],
      schemaRef: null,
    });
    expect(lookupLabels(fields)).toEqual([
      'p1 incident',
      'p1',
      'sev 1',
      'sev1',
    ]);
    expect(matchOf(fields, 'p1 INCIDENT')).toBe('prefLabel');
    expect(matchOf(fields, 'sev-1')).toBe('altLabel');
    expect(matchOf(fields, 'SEV1')).toBe('hiddenLabel');
    expect(matchOf(fields, 'outage')).toBeNull();
  });

  it('refuses itself as broader or related', () => {
    const fields = normalizeConceptFields({
      prefLabel: 'x',
      definition: 'y',
      broader: [ID],
      related: [ID],
    });
    expect(conceptFieldProblems(ID, fields).map((p) => p.pointer)).toEqual([
      '/fields/broader',
      '/fields/related',
    ]);
    expect(
      conceptFieldProblems(
        ID,
        normalizeConceptFields({ prefLabel: '--', definition: 'y' }),
      ),
    ).toHaveLength(1);
  });

  it('finds cycles through published broader concepts', () => {
    const broaderOf = new Map([
      ['b', ['c']],
      ['c', [ID]],
    ]);
    expect(makesCycle(ID, ['b'], broaderOf)).toBe(true);
    expect(makesCycle(ID, ['c'], new Map([['c', ['d']]]))).toBe(false);
    expect(
      makesCycle(
        ID,
        ['x'],
        new Map([
          ['x', ['y']],
          ['y', ['x']],
        ]),
      ),
    ).toBe(false);
  });

  it('names the same owner or the organization', () => {
    const org = { projectId: null, departmentId: null };
    const project = { projectId: 'p', departmentId: null };
    expect(canName(project, org)).toBe(true);
    expect(canName(project, project)).toBe(true);
    expect(canName(org, project)).toBe(false);
    expect(canName(project, { projectId: 'q', departmentId: null })).toBe(
      false,
    );
  });

  it('overlaps scopes, none meaning everywhere', () => {
    const team = { type: 'team' as const, id: 't' };
    const other = { type: 'team' as const, id: 'u' };
    expect(scopesOverlap([], [team])).toBe(true);
    expect(scopesOverlap([team], [team, other])).toBe(true);
    expect(scopesOverlap([team], [other])).toBe(false);
  });

  it('applies where it is owned or scoped, the organization’s everywhere', () => {
    const base = { projectId: null, departmentId: null, scopes: [] };
    expect(appliesIn(base, { projectId: 'p' })).toBe(true);
    expect(
      appliesIn(
        { ...base, scopes: [{ type: 'team', id: 't' }] },
        { projectId: 'p' },
      ),
    ).toBe(false);
    expect(
      appliesIn(
        { ...base, scopes: [{ type: 'project', id: 'p' }] },
        { projectId: 'p' },
      ),
    ).toBe(true);
    expect(
      appliesIn({ ...base, departmentId: 'd' }, { departmentId: 'd' }),
    ).toBe(true);
    expect(appliesIn({ ...base, projectId: 'q' }, { projectId: 'p' })).toBe(
      false,
    );
  });
});
