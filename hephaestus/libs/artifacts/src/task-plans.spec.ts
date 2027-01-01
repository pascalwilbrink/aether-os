import type { ApiTypes } from '@hephaestus/core';

import {
  creationOrder,
  effectiveDependencies,
  planNesting,
  planProblems,
  satisfiedBy,
  type PlanInput,
  type PlanParent,
} from './task-plans.js';

function entry(
  key: string,
  extra: Partial<ApiTypes.TaskPlanEntry> = {},
): ApiTypes.TaskPlanEntry {
  return { key, title: key, description: `Do ${key}.`, ...extra };
}

function plan(
  entries: ApiTypes.TaskPlanEntry[],
  extra: Partial<PlanInput> = {},
): PlanInput {
  return { summary: 'The approach.', entries, ...extra };
}

describe('planProblems', () => {
  it('accepts a plan with dependencies and an outcome entry', () => {
    expect(
      planProblems(
        plan([entry('a'), entry('b', { dependsOn: ['a'] })], {
          outcomeEntryKey: 'b',
        }),
        false,
      ),
    ).toEqual([]);
  });

  it('lists every problem', () => {
    const problems = planProblems(
      plan(
        [
          entry('Bad Key'),
          entry('a', { dependsOn: ['a', 'zz'] }),
          entry('a'),
          entry('j', {
            acceptanceCriteria: [
              {
                key: 'judged',
                description: 'Good.',
                check: { type: 'judge', evaluatorId: crypto.randomUUID() },
              },
            ],
          }),
        ],
        { summary: ' ', outcomeEntryKey: 'gone' },
      ),
      false,
    );
    expect(problems).toEqual([
      'Give a summary: the approach, in a few sentences.',
      'The key "Bad Key" isn\'t lowercase letters, digits and dashes.',
      'The key a is used twice.',
      'a depends on itself.',
      "a depends on zz, which isn't an entry of the plan.",
      "j's criterion judged is a judge check; plans can't have those yet.",
      "The outcome entry gone isn't an entry of the plan.",
    ]);
  });

  it('refuses no entries and too many', () => {
    expect(planProblems(plan([]), false)[0]).toContain('1 to 20 entries');
    const many = Array.from({ length: 21 }, (_, at) => entry(`e${at}`));
    expect(planProblems(plan(many), false)[0]).toContain('this one has 21');
  });

  it("checks each entry's brief as a task's", () => {
    const problems = planProblems(
      plan([
        entry('pr', {
          deliverables: [
            { key: 'pr', kind: 'pull_request', description: 'The change.' },
          ],
        }),
      ]),
      false,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^pr: /);
    expect(
      planProblems(
        plan([
          entry('pr', {
            deliverables: [
              { key: 'pr', kind: 'pull_request', description: 'The change.' },
            ],
          }),
        ]),
        true,
      ),
    ).toEqual([]);
  });

  it('finds a cycle', () => {
    expect(
      planProblems(
        plan([
          entry('a', { dependsOn: ['c'] }),
          entry('b', { dependsOn: ['a'] }),
          entry('c', { dependsOn: ['b'] }),
        ]),
        false,
      ),
    ).toEqual(['The entries depend on each other in a cycle: a → c → b → a.']);
  });
});

describe('planProblems with groups and milestones', () => {
  it('accepts groups, milestones and a template entry', () => {
    expect(
      planProblems(
        plan(
          [
            entry('backend', { milestoneKey: 'build' }),
            entry('model', { parentKey: 'backend' }),
            entry('api', { parentKey: 'backend', dependsOn: ['model'] }),
            entry('docs', {
              milestoneKey: 'ship',
              template: { templateId: crypto.randomUUID() },
            }),
          ],
          {
            outcomeEntryKey: 'backend',
            milestones: [
              { key: 'build', title: 'Built' },
              { key: 'ship', title: 'Shipped', dependsOn: ['build'] },
            ],
          },
        ),
        false,
      ),
    ).toEqual([]);
  });

  it("refuses what a group can't have, and a template with an agent", () => {
    expect(
      planProblems(
        plan([
          entry('group', {
            agentId: crypto.randomUUID(),
            inputFiles: [{ fileId: crypto.randomUUID() }],
          }),
          entry('part', { parentKey: 'group' }),
          entry('templated', {
            agentId: crypto.randomUUID(),
            template: { templateId: crypto.randomUUID() },
          }),
        ]),
        false,
      ),
    ).toEqual([
      "group has parts, so it doesn't run itself: give its parts an agent, input files instead.",
      'templated is made from a template, which names its agent: leave out agentId.',
    ]);
  });

  it('refuses unknown groups and milestones, and an outcome inside a group', () => {
    expect(
      planProblems(
        plan(
          [
            entry('a', { parentKey: 'gone', milestoneKey: 'nowhere' }),
            entry('g'),
            entry('b', { parentKey: 'g' }),
          ],
          {
            outcomeEntryKey: 'b',
            milestones: [{ key: 'empty', title: 'Nothing' }],
          },
        ),
        false,
      ),
    ).toEqual([
      'The milestone empty has no entries; give it some or leave it out.',
      "a belongs to the milestone nowhere, which isn't a milestone of the plan.",
      "a is part of gone, which isn't an entry of the plan.",
      'The outcome entry b is part of g; name an entry that is part of no other.',
    ]);
  });

  it('refuses groups too deep, a dependency within the family and a part cycle', () => {
    expect(
      planProblems(
        plan([
          entry('a'),
          entry('b', { parentKey: 'a' }),
          entry('c', { parentKey: 'b' }),
          entry('d', { parentKey: 'c', dependsOn: ['a'] }),
        ]),
        false,
      ),
    ).toEqual([
      'd is 3 groups deep; groups nest at most 2 deep.',
      'd depends on a, which it is part of or which is part of it.',
    ]);
    expect(
      planProblems(
        plan([entry('a', { parentKey: 'b' }), entry('b', { parentKey: 'a' })]),
        false,
      ),
    ).toEqual(['The entries are parts of each other in a cycle: a → b → a.']);
  });

  it('finds a wait that never ends through a group', () => {
    // x waits for the group, which waits for its part, which waits for x.
    const problems = planProblems(
      plan([
        entry('group'),
        entry('part', { parentKey: 'group', dependsOn: ['x'] }),
        entry('x', { dependsOn: ['group'] }),
      ]),
      false,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^The entries depend on each other in a cycle/);
  });

  it('finds milestones in a cycle', () => {
    expect(
      planProblems(
        plan(
          [
            entry('a', { milestoneKey: 'm1' }),
            entry('b', { milestoneKey: 'm2' }),
          ],
          {
            milestones: [
              { key: 'm1', title: 'One', dependsOn: ['m2'] },
              { key: 'm2', title: 'Two', dependsOn: ['m1'] },
            ],
          },
        ),
        false,
      ),
    ).toEqual([
      'The milestones depend on each other in a cycle: m1 → m2 → m1.',
    ]);
  });
});

describe('planProblems with inputs', () => {
  it('accepts inputs from entries it waits for, directly or through a milestone or group', () => {
    expect(
      planProblems(
        plan(
          [
            entry('design', {
              milestoneKey: 'm1',
              deliverables: [
                { key: 'spec', kind: 'text', description: 'The spec.' },
              ],
            }),
            entry('group', { milestoneKey: 'm2' }),
            entry('build', {
              parentKey: 'group',
              inputs: [{ entryKey: 'design', deliverableKey: 'spec' }],
            }),
            entry('ship', {
              dependsOn: ['group'],
              inputs: [{ entryKey: 'group' }, { entryKey: 'design' }],
            }),
          ],
          {
            milestones: [
              { key: 'm1', title: 'Designed' },
              { key: 'm2', title: 'Built', dependsOn: ['m1'] },
            ],
          },
        ),
        false,
      ),
    ).toEqual([
      // ship waits for group, not for design.
      "ship takes an input from design without waiting for it: add it to ship's dependsOn.",
    ]);
  });

  it('refuses unknown entries, deliverables, groups with inputs and repeats', () => {
    const problems = planProblems(
      plan([
        entry('a', {
          deliverables: [{ key: 'notes', kind: 'text', description: 'N.' }],
        }),
        entry('g', { inputs: [{ entryKey: 'a' }] }),
        entry('part', { parentKey: 'g' }),
        entry('b', {
          dependsOn: ['a', 'g'],
          inputs: [
            { entryKey: 'nope' },
            { entryKey: 'a', deliverableKey: 'report' },
            { entryKey: 'g', deliverableKey: 'notes' },
            { entryKey: 'a' },
            { entryKey: 'a' },
          ],
        }),
      ]),
      false,
    );
    expect(problems).toEqual([
      "g has parts, so it doesn't run itself: give its parts inputs instead.",
    ]);
    const next = planProblems(
      plan([
        entry('a', {
          deliverables: [{ key: 'notes', kind: 'text', description: 'N.' }],
        }),
        entry('g'),
        entry('part', { parentKey: 'g' }),
        entry('b', {
          dependsOn: ['a', 'g'],
          inputs: [
            { entryKey: 'nope' },
            { entryKey: 'a', deliverableKey: 'report' },
            { entryKey: 'g', deliverableKey: 'notes' },
            { entryKey: 'a' },
            { entryKey: 'a' },
          ],
        }),
      ]),
      false,
    );
    expect(next).toEqual([
      "b takes an input from nope, which isn't an entry of the plan.",
      'b takes the deliverable report of a, which has no such deliverable.',
      'b takes the deliverable notes of g, a group, which has no deliverables: name the part that has it.',
      'b names the input a/ twice.',
    ]);
  });
});

describe('effectiveDependencies', () => {
  it("adds earlier milestones' entries and the group's own dependencies", () => {
    const dependencies = effectiveDependencies(
      plan(
        [
          entry('design', { milestoneKey: 'm1' }),
          entry('group', { dependsOn: ['design'], milestoneKey: 'm2' }),
          entry('part', { parentKey: 'group' }),
          entry('late', { milestoneKey: 'm2' }),
        ],
        {
          milestones: [
            { key: 'm1', title: 'One' },
            { key: 'm2', title: 'Two', dependsOn: ['m1'] },
          ],
        },
      ),
    );
    expect(Object.fromEntries(dependencies)).toEqual({
      design: [],
      group: ['design'],
      part: ['design'],
      late: ['design'],
    });
  });
});

describe('planNesting', () => {
  it('counts the groups above the deepest entry', () => {
    expect(planNesting([entry('a')])).toBe(0);
    expect(
      planNesting([
        entry('a'),
        entry('b', { parentKey: 'a' }),
        entry('c', { parentKey: 'b' }),
      ]),
    ).toBe(2);
  });
});

describe('creationOrder', () => {
  it('puts parts after their group, and a group before what it waits for', () => {
    expect(
      creationOrder([
        entry('part', { parentKey: 'group' }),
        entry('group', { dependsOn: ['first'] }),
        entry('first'),
      ]).map((e) => e.key),
    ).toEqual(['group', 'first', 'part']);
  });

  it('puts each entry after those it depends on, otherwise as written', () => {
    expect(
      creationOrder([
        entry('api', { dependsOn: ['model'] }),
        entry('docs'),
        entry('model'),
      ]).map((e) => e.key),
    ).toEqual(['docs', 'model', 'api']);
  });
});

describe('satisfies', () => {
  const parent: PlanParent = {
    requirements: [
      { key: 'login', description: 'People sign in.' },
      { key: 'logout', description: 'People sign out.' },
    ],
    constraints: [{ key: 'no-deps', description: 'No new dependencies.' }],
    acceptanceCriteria: [
      {
        key: 'login-tests',
        description: 'The login tests pass.',
        requirementKey: 'login',
        check: { type: 'command', command: 'pnpm test login' },
        source: 'task',
      },
      {
        key: 'lint',
        description: 'Lint passes.',
        check: { type: 'command', command: 'pnpm lint' },
        source: 'task',
      },
    ],
  };

  it('accepts a plan whose entries take on every requirement', () => {
    expect(
      planProblems(
        plan([
          entry('in', { satisfies: ['login', 'no-deps'] }),
          entry('out', { satisfies: ['logout'] }),
        ]),
        false,
        parent,
      ),
    ).toEqual([]);
  });

  it('needs nothing when no entry names any', () => {
    expect(planProblems(plan([entry('all')]), false, parent)).toEqual([]);
  });

  it('refuses unknown keys, repeats, groups, clashes and requirements left over', () => {
    expect(
      planProblems(
        plan([
          entry('group', { satisfies: ['logout'] }),
          entry('part', {
            parentKey: 'group',
            satisfies: ['login', 'login', 'gone'],
            requirements: [{ key: 'login', description: 'Mine.' }],
            acceptanceCriteria: [
              {
                key: 'login-tests',
                description: 'Mine too.',
                check: { type: 'manual' },
              },
            ],
          }),
        ]),
        false,
        parent,
      ),
    ).toEqual([
      "group has parts, so it doesn't run itself: give its parts requirements to satisfy instead.",
      'part: The key login is used twice among the requirements and constraints.',
      'part has its own requirement or constraint login and satisfies yours: name it in one place.',
      'part has a criterion login-tests, and so has the requirement login it satisfies: rename its own.',
      'part names login in satisfies twice.',
      "part satisfies gone, which isn't one of your task's requirements or constraints (login, logout, no-deps).",
      'No entry satisfies logout: every requirement of your task needs an entry that takes it on.',
    ]);
  });

  it("adds the items and the criteria that check them to the entry's own", () => {
    const taken = satisfiedBy(
      entry('in', {
        satisfies: ['login', 'no-deps'],
        requirements: [{ key: 'form', description: 'A form.' }],
      }),
      parent,
    );
    expect(taken).toEqual({
      requirements: [
        { key: 'form', description: 'A form.' },
        { key: 'login', description: 'People sign in.' },
      ],
      constraints: [{ key: 'no-deps', description: 'No new dependencies.' }],
      acceptanceCriteria: [
        {
          key: 'login-tests',
          description: 'The login tests pass.',
          requirementKey: 'login',
          check: { type: 'command', command: 'pnpm test login' },
        },
      ],
    });
  });
});
