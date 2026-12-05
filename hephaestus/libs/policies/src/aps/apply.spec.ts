import { applyDecision, MASK } from './apply.js';
import type { ToolCallContext } from './types.js';

const context = (): ToolCallContext => ({
  tool_name: 'search',
  arguments: {
    query: 'key sk-123 and sk-456',
    filters: [{ value: 'sk-789' }, { value: 'plain' }],
    limit: 5,
  },
  calling_message: { role: 'assistant', content: '' },
  metadata: { agent_id: 'a', session_id: 's', timestamp: 't' },
});

describe('applyDecision', () => {
  it('leaves the given context alone', () => {
    const original = context();
    const changed = applyDecision(original, {
      decision: 'redact',
      redactions: [{ field: 'arguments.query', strategy: 'mask' }],
    });
    expect(changed.arguments.query).toBe(MASK);
    expect(original).toEqual(context());
  });

  it('masks a field, or the pattern in it, with the replacement', () => {
    expect(
      applyDecision(context(), {
        decision: 'redact',
        redactions: [
          {
            field: 'arguments.query',
            strategy: 'mask',
            pattern: 'sk-\\d+',
            replacement: '***',
          },
        ],
      }).arguments.query,
    ).toBe('key *** and ***');
  });

  it('replaces a pattern in every text within a field, through * too', () => {
    const changed = applyDecision(context(), {
      decision: 'redact',
      redactions: [
        { field: 'arguments', strategy: 'replace', pattern: 'sk-\\d+' },
      ],
    });
    expect(changed.arguments).toEqual({
      query: 'key  and ',
      filters: [{ value: '' }, { value: 'plain' }],
      limit: 5,
    });
    expect(
      applyDecision(context(), {
        decision: 'redact',
        redactions: [
          {
            field: 'arguments.filters.*.value',
            strategy: 'replace',
            pattern: '^sk-.*$',
            replacement: 'x',
          },
        ],
      }).arguments.filters,
    ).toEqual([{ value: 'x' }, { value: 'plain' }]);
  });

  it('removes keys and list elements, and ignores paths that find nothing', () => {
    const changed = applyDecision(context(), {
      decision: 'redact',
      redactions: [
        { field: 'arguments.limit', strategy: 'remove' },
        { field: 'arguments.filters.0', strategy: 'remove' },
        { field: 'arguments.missing.deep', strategy: 'remove' },
      ],
    });
    expect(changed.arguments).toEqual({
      query: 'key sk-123 and sk-456',
      filters: [{ value: 'plain' }],
    });
  });

  it('sets, prepends and appends, then applies its redactions', () => {
    const changed = applyDecision(context(), {
      decision: 'transform',
      transformation: {
        operations: [
          { op: 'set', field: 'arguments.limit', value: 10 },
          { op: 'set', field: 'arguments.scope.project', value: 'p-1' },
          { op: 'prepend', field: 'arguments.query', value: 'safe: ' },
          { op: 'append', field: 'arguments.filters', value: { value: 'new' } },
        ],
      },
      redactions: [
        { field: 'arguments.query', strategy: 'replace', pattern: 'sk-\\d+' },
      ],
    });
    expect(changed.arguments).toEqual({
      query: 'safe: key  and ',
      filters: [{ value: 'sk-789' }, { value: 'plain' }, { value: 'new' }],
      limit: 10,
      scope: { project: 'p-1' },
    });
  });

  it.each([
    [
      'a bad pattern',
      {
        decision: 'redact' as const,
        redactions: [
          { field: 'arguments', strategy: 'replace' as const, pattern: '(' },
        ] as [never],
      },
      /isn't a regular expression/,
    ],
    [
      'an empty path segment',
      {
        decision: 'redact' as const,
        redactions: [
          { field: 'arguments..query', strategy: 'mask' as const },
        ] as [never],
      },
      /isn't a field path/,
    ],
    [
      'appending to a number',
      {
        decision: 'transform' as const,
        transformation: {
          operations: [
            { op: 'append' as const, field: 'arguments.limit', value: 'x' },
          ],
        },
      },
      /neither text nor a list/,
    ],
  ])('refuses %s', (_, decision, message) => {
    expect(() => applyDecision(context(), decision)).toThrow(message);
  });

  it('never walks into the prototype', () => {
    expect(() =>
      applyDecision(context(), {
        decision: 'transform',
        transformation: {
          operations: [
            { op: 'set', field: 'arguments.__proto__.polluted', value: true },
          ],
        },
      }),
    ).toThrow(/names nothing/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
