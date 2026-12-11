import type { ApiTypes } from '@hephaestus/core';

import { creationOrder, planProblems, type PlanInput } from './task-plans.js';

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

describe('creationOrder', () => {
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
