import { withFields } from './http-episteme-source.js';

describe('withFields', () => {
  it("puts a concept's labels, definition and examples above its Markdown", () => {
    expect(
      withFields('Background.', {
        prefLabel: 'P1 incident',
        altLabels: ['P1', 'Sev 1'],
        definition: 'An incident that stops customers.',
        examples: [
          { text: 'Checkout is down.' },
          { text: 'A typo.', counterexample: true },
        ],
      }),
    ).toBe(
      [
        'P1 incident: An incident that stops customers.',
        'Also called: P1, Sev 1.',
        'Example: Checkout is down.',
        'Not an example: A typo.',
        '',
        'Background.',
      ].join('\n'),
    );
  });

  it('keeps other content as it is', () => {
    expect(withFields('# Policy', null)).toBe('# Policy');
    expect(withFields('# Policy', undefined)).toBe('# Policy');
    expect(withFields('', { prefLabel: 'A', definition: 'B.' })).toBe('A: B.');
  });
});
