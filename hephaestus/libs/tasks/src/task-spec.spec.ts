import { describe, expect, it } from 'vitest';

import { parseSpec, pinSpec } from './task-spec.js';
import { TaskSpecInvalidError } from './task.errors.js';

const SPEC = `# Sign-in

An introduction the task doesn't get.

## REQ-1: Sign in with a passkey
A person with a passkey signs in without a password.

Only on Pistis's own page.

- REQ-1.1: Signing in with a passkey works.
- REQ-1.2: The tests pass: \`$ pnpm test -- sign-in\`

## Notes

Prose again.

### REQ-2: Recovery codes
- REQ-2.1: A recovery code signs in once.

\`\`\`md
## REQ-9: Not a requirement, in a code block
- REQ-9.1: Nor this.
\`\`\`
`;

describe('parseSpec', () => {
  it('reads requirements, their descriptions and criteria', () => {
    const { spec, problems } = parseSpec(SPEC);
    expect(problems).toEqual([]);
    expect(spec?.requirements).toEqual([
      {
        key: 'REQ-1',
        description:
          "Sign in with a passkey\n\nA person with a passkey signs in without a password.\n\nOnly on Pistis's own page.",
      },
      {
        key: 'REQ-2',
        description:
          'Recovery codes\n\n```md\n## REQ-9: Not a requirement, in a code block\n- REQ-9.1: Nor this.\n```',
      },
    ]);
    expect(spec?.criteria).toEqual([
      {
        key: 'REQ-1.1',
        description: 'Signing in with a passkey works.',
        requirementKey: 'REQ-1',
        check: { type: 'manual' },
      },
      {
        key: 'REQ-1.2',
        description: 'The tests pass: `$ pnpm test -- sign-in`',
        requirementKey: 'REQ-1',
        check: { type: 'command', command: 'pnpm test -- sign-in' },
      },
      {
        key: 'REQ-2.1',
        description: 'A recovery code signs in once.',
        requirementKey: 'REQ-2',
        check: { type: 'manual' },
      },
    ]);
  });

  it('says what is wrong with a spec that breaks the convention', () => {
    const { spec, problems } = parseSpec(
      '## REQ-1: One\n- REQ-2.1: Under another\n## REQ-1: Again\n',
    );
    expect(spec).toBeNull();
    expect(problems).toEqual([
      'The criterion REQ-2.1 is under the requirement REQ-1, not its own',
      'The spec names REQ-1 more than once',
    ]);
    expect(parseSpec('# Just prose\n\nNothing to implement.').problems).toEqual(
      [
        'The spec has no requirements: each is a heading like `## REQ-1: Title`',
      ],
    );
  });

  it('refuses more requirements than a task takes', () => {
    const many = Array.from(
      { length: 51 },
      (_, i) => `## REQ-${i + 1}: Item ${i + 1}`,
    ).join('\n');
    expect(parseSpec(many).problems).toEqual([
      'The spec has 51 requirements, more than 50',
    ]);
  });
});

describe('pinSpec', () => {
  it('records what it read and what it added', () => {
    const pinned = pinSpec({ id: 'a1', title: 'Sign-in spec' }, SPEC);
    expect(pinned.record).toEqual({
      artifactId: 'a1',
      title: 'Sign-in spec',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      requirementKeys: ['REQ-1', 'REQ-2'],
      criterionKeys: ['REQ-1.1', 'REQ-1.2', 'REQ-2.1'],
    });
  });

  it('is TASK_SPEC_INVALID for text that is no spec', () => {
    expect(() => pinSpec({ id: 'a1', title: 'Notes' }, 'Notes')).toThrow(
      TaskSpecInvalidError,
    );
  });
});
