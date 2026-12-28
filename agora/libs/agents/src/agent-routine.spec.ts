import { describe, expect, it } from 'vitest';

import { routineProblems } from './agent-routine.js';

const owner = { sub: 'user-1', subType: 'user' as const };
const routineVersion = {
  tools: [],
  skills: [],
  policySetVersionId: null,
  runtime: {
    provider: 'claude-code',
    executionMode: 'coding' as const,
    sandboxRequired: false,
    engine: 'routine' as const,
    routine: { routineId: 'trig_abc', ownerUserId: 'user-1' },
  },
};

describe('routineProblems', () => {
  it('accepts a routine version by its owner', () => {
    expect(routineProblems(routineVersion, owner)).toEqual([]);
  });

  it('accepts a Mastra version without a routine', () => {
    expect(
      routineProblems(
        {
          ...routineVersion,
          runtime: {
            provider: 'mastra',
            executionMode: 'standard',
            sandboxRequired: true,
          },
        },
        owner,
      ),
    ).toEqual([]);
  });

  it('refuses a routine on another engine', () => {
    expect(
      routineProblems(
        {
          ...routineVersion,
          runtime: { ...routineVersion.runtime, engine: 'mastra' },
        },
        owner,
      ),
    ).toEqual(['runtime.routine goes only with runtime.engine "routine"']);
  });

  it('refuses someone else, or a service account, as the author', () => {
    expect(
      routineProblems(routineVersion, { sub: 'user-2', subType: 'user' }),
    ).toHaveLength(1);
    expect(
      routineProblems(routineVersion, {
        sub: 'user-1',
        subType: 'service_account',
      }),
    ).toHaveLength(1);
  });

  it('lists every problem at once', () => {
    const problems = routineProblems(
      {
        tools: [{ name: 'github', enabled: true }],
        skills: [{ name: 'review', version: '1', enabled: true }],
        policySetVersionId: '0190a000-0000-7000-8000-000000000001',
        runtime: {
          ...routineVersion.runtime,
          sandboxRequired: true,
          routine: undefined,
        },
      },
      owner,
    );
    // Its pin isn't one: APS checks what's sent and reported.
    expect(problems).toHaveLength(4);
  });

  it('takes a policy pin and sandbox settings for its checks', () => {
    expect(
      routineProblems(
        {
          ...routineVersion,
          policySetVersionId: '0190a000-0000-7000-8000-000000000001',
          runtime: {
            ...routineVersion.runtime,
            sandboxImage: 'node:22-slim',
            networkAccess: 'restricted',
          },
        },
        owner,
      ),
    ).toEqual([]);
  });
});
