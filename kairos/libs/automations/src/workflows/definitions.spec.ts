import {
  definitionProblems,
  durationMs,
  fillCondition,
  holds,
  renderText,
  scopeOf,
  type WorkflowDefinition,
} from './definitions.js';

const AGENT = '0193a1b2-c3d4-7e5f-8a9b-0000000000a1';

const task = (next?: string | null, onFailure?: string | null) => ({
  type: 'task' as const,
  task: { agentId: AGENT, title: 'Fix it', instructions: 'Do the work.' },
  ...(next !== undefined ? { next } : {}),
  ...(onFailure !== undefined ? { onFailure } : {}),
});

const pointers = (definition: WorkflowDefinition) =>
  definitionProblems(definition).map((problem) => problem.pointer);

describe('durationMs', () => {
  it('reads days, hours, minutes and seconds', () => {
    expect(durationMs('PT1H')).toBe(3_600_000);
    expect(durationMs('P1DT2H30M')).toBe((26 * 60 + 30) * 60_000);
    expect(durationMs('PT90S')).toBe(90_000);
  });

  it('refuses what isn’t one', () => {
    for (const text of ['P', 'PT', '1H', 'P1W', 'PT1.5H', '']) {
      expect(durationMs(text)).toBeNull();
    }
  });
});

describe('definitionProblems', () => {
  it('accepts a workflow with every kind of step', () => {
    expect(
      definitionProblems({
        start: 'triage',
        steps: {
          triage: {
            ...task('decide', 'stop'),
            task: {
              agentId: AGENT,
              title: 'Triage #{{trigger.issue.number}}',
              instructions: 'Run {{run.id}}: {{trigger.issue.title}}',
            },
          },
          decide: {
            type: 'branch',
            cases: [
              {
                when: {
                  all: [
                    { field: 'steps.triage.outcome', equals: 'succeeded' },
                    {
                      not: {
                        field: 'steps.triage.failureReason',
                        exists: true,
                      },
                    },
                  ],
                },
                next: 'review',
              },
            ],
            otherwise: 'stop',
          },
          review: {
            type: 'approval',
            title: 'Ship {{steps.triage.taskId}}?',
            timeout: 'P2D',
            next: 'pause',
            onRejected: 'stop',
            onTimeout: 'stop',
          },
          pause: { type: 'wait', duration: 'PT1H', next: 'triage' },
          stop: { type: 'end', outcome: 'failed', message: 'No.' },
        },
      }),
    ).toEqual([]);
  });

  it('points at steps that are named but missing', () => {
    expect(
      pointers({
        start: 'nope',
        steps: {
          a: task('b', 'c'),
          d: {
            type: 'branch',
            cases: [{ when: { field: 'run.id', exists: true }, next: 'e' }],
          },
        },
      }),
    ).toEqual([
      '/definition/start',
      '/definition/steps/a/next',
      '/definition/steps/a/onFailure',
      '/definition/steps/d/cases/0/next',
    ]);
  });

  it('wants exactly one of task and template', () => {
    expect(pointers({ start: 'a', steps: { a: { type: 'task' } } })).toEqual([
      '/definition/steps/a',
    ]);
  });

  it('refuses unknown fields in texts and conditions', () => {
    const problems = definitionProblems({
      start: 'a',
      steps: {
        a: {
          ...task('b'),
          task: {
            agentId: AGENT,
            title: '{{issue.number}}',
            instructions: '{{steps.b.taskId}} {{steps.nope.outcome}}',
          },
        },
        b: {
          type: 'branch',
          cases: [{ when: { field: 'trigger.nope', equals: 1 }, next: 'a' }],
        },
      },
    });
    expect(problems.map((problem) => problem.pointer)).toEqual([
      '/definition/steps/a/task/title',
      '/definition/steps/a/task/instructions',
      '/definition/steps/b/cases/0/when/field',
    ]);
    expect(problems[0].detail).toContain('Unknown field issue.number');
  });

  it("knows a start by hand's inputs and the work's fields", () => {
    const problems = definitionProblems({
      start: 'a',
      steps: {
        a: {
          ...task(null),
          task: {
            title: '{{trigger.workItem.title}} for {{trigger.input.customer}}',
            instructions:
              '{{trigger.workItem.id}} {{trigger.agent.id}} {{trigger.input.9bad}}',
          },
        },
      },
    });
    // An agent may be left out (the work's); an input name starts with a letter.
    expect(problems.map((problem) => problem.pointer)).toEqual([
      '/definition/steps/a/task/instructions',
    ]);
    expect(problems[0].detail).toContain('input.<name>');
  });

  it('checks the shape of conditions', () => {
    expect(
      pointers({
        start: 'a',
        steps: {
          a: {
            type: 'branch',
            cases: [
              { when: { field: 'run.id' }, next: 'b' },
              {
                when: { field: 'run.id', equals: 'x', exists: true },
                next: 'b',
              },
              { when: { all: [], any: [] }, next: 'b' },
              {
                when: { not: { field: 'run.id', exists: true }, equals: 1 },
                next: 'b',
              },
              {
                when: {
                  not: {
                    not: {
                      not: { not: { not: { field: 'run.id', exists: true } } },
                    },
                  },
                },
                next: 'b',
              },
            ],
          },
          b: { type: 'end', outcome: 'succeeded' },
        },
      }),
    ).toEqual([
      '/definition/steps/a/cases/0/when',
      '/definition/steps/a/cases/1/when',
      '/definition/steps/a/cases/2/when',
      '/definition/steps/a/cases/3/when',
      '/definition/steps/a/cases/4/when/not/not/not/not/not',
    ]);
  });

  it('bounds waits and timeouts', () => {
    expect(
      pointers({
        start: 'a',
        steps: {
          a: { type: 'wait', duration: 'PT30S', next: 'b' },
          b: { type: 'wait', duration: 'P31D', next: 'c' },
          c: { type: 'approval', title: 'OK?', timeout: 'PT1M' },
        },
      }),
    ).toEqual(['/definition/steps/a/duration', '/definition/steps/b/duration']);
  });

  it('refuses steps never reached', () => {
    expect(pointers({ start: 'a', steps: { a: task(), b: task() } })).toEqual([
      '/definition/steps/b',
    ]);
  });

  it('refuses loops through branches alone, not loops with a task', () => {
    const problems = definitionProblems({
      start: 'a',
      steps: {
        a: {
          type: 'branch',
          cases: [{ when: { field: 'run.id', exists: true }, next: 'b' }],
        },
        b: {
          type: 'branch',
          cases: [{ when: { field: 'run.id', exists: true }, next: 'a' }],
        },
      },
    });
    expect(problems).toEqual([
      {
        pointer: '/definition/steps/a',
        detail: expect.stringContaining('a → b → a'),
      },
    ]);
    expect(
      definitionProblems({
        start: 'a',
        steps: {
          a: task('b'),
          b: {
            type: 'branch',
            cases: [
              {
                when: { field: 'steps.a.outcome', equals: 'failed' },
                next: 'a',
              },
            ],
          },
        },
      }),
    ).toEqual([]);
  });
});

describe('conditions and texts', () => {
  const scope = scopeOf({
    id: 'run-1',
    workflowId: 'wf-1',
    automationId: 'auto-1',
    fields: { 'issue.number': '42', 'issue.title': 'Broken', label: '' },
    results: {
      triage: {
        outcome: 'failed',
        taskId: 't-1',
        failureReason: 'timeout',
        primaryArtifactId: null,
      },
    },
  });

  it('compares fields as text, and knows what exists', () => {
    expect(holds({ field: 'trigger.issue.number', equals: 42 }, scope)).toBe(
      true,
    );
    expect(
      holds({ field: 'trigger.issue.number', in: ['41', 42] }, scope),
    ).toBe(true);
    expect(
      holds({ field: 'steps.triage.outcome', equals: 'succeeded' }, scope),
    ).toBe(false);
    expect(
      holds({ field: 'steps.triage.primaryArtifactId', equals: null }, scope),
    ).toBe(true);
    expect(
      holds({ field: 'steps.triage.primaryArtifactId', exists: false }, scope),
    ).toBe(true);
    // A step that hasn't run has no results: missing equals nothing, not even null.
    expect(holds({ field: 'steps.review.outcome', equals: null }, scope)).toBe(
      false,
    );
    expect(holds({ field: 'steps.review.outcome', exists: false }, scope)).toBe(
      true,
    );
  });

  it('combines conditions', () => {
    expect(
      holds(
        {
          any: [
            { field: 'steps.triage.outcome', equals: 'succeeded' },
            {
              all: [
                {
                  field: 'steps.triage.failureReason',
                  in: ['timeout', 'infrastructure'],
                },
                { not: { field: 'trigger.label', equals: 'skip' } },
              ],
            },
          ],
        },
        scope,
      ),
    ).toBe(true);
  });

  it('leaves automation.id out of a run started by hand', () => {
    const byHand = scopeOf({
      id: 'run-2',
      workflowId: 'wf-1',
      automationId: null,
      fields: { 'input.customer': 'Acme' },
      results: {},
    });
    expect(
      renderText('{{trigger.input.customer}}/{{automation.id}}', byHand),
    ).toBe('Acme/');
    expect(holds({ field: 'automation.id', exists: true }, byHand)).toBe(false);
  });

  it('fills in texts, leaving the issue title for Hephaestus', () => {
    expect(
      renderText(
        '#{{trigger.issue.number}} {{trigger.issue.title}} after {{steps.triage.taskId}} ({{steps.review.comment}}) in {{run.id}}',
        scope,
      ),
    ).toBe('#42 {{issue.title}} after t-1 () in run-1');
  });
});

describe('event steps', () => {
  const waitFor = (step: object): WorkflowDefinition => ({
    start: 'wait',
    steps: {
      wait: {
        type: 'event',
        event: 'ergon.work-item.status-changed',
        next: 'done',
        ...step,
      } as WorkflowDefinition['steps'][string],
      done: { type: 'end', outcome: 'succeeded' },
    },
  });

  it("checks the event, its fields and the run's fields in values", () => {
    expect(
      pointers(
        waitFor({
          when: {
            all: [
              { field: 'workItem.id', equals: '{{trigger.workItem.id}}' },
              { field: 'to', in: ['done', '{{steps.wait.to}}'] },
            ],
          },
          timeout: 'P2D',
        }),
      ),
    ).toEqual([]);
    expect(pointers(waitFor({ event: 'nope.event' }))).toEqual([
      '/definition/steps/wait/event',
    ]);
    expect(
      pointers(
        waitFor({
          when: { field: 'trigger.workItem.id', equals: '{{run.nope}}' },
          timeout: 'P31D',
        }),
      ),
    ).toEqual([
      '/definition/steps/wait/timeout',
      '/definition/steps/wait/when/field',
      '/definition/steps/wait/when/equals',
    ]);
  });

  it("fills in the run's fields, leaving the rest as they are", () => {
    expect(
      fillCondition(
        {
          all: [
            { field: 'workItem.id', equals: '{{trigger.workItem.id}}' },
            { not: { field: 'to', in: ['{{steps.a.to}}', 3] } },
            { field: 'from', exists: true },
          ],
        },
        { 'trigger.workItem.id': 'w-1' },
      ),
    ).toEqual({
      all: [
        { field: 'workItem.id', equals: 'w-1' },
        { not: { field: 'to', in: ['', 3] } },
        { field: 'from', exists: true },
      ],
    });
  });
});

describe('work steps', () => {
  it("creates work and moves it, using the run's fields", () => {
    expect(
      definitionProblems({
        start: 'make',
        steps: {
          make: {
            type: 'work',
            create: {
              type: 'bug',
              title: 'Follow up on {{trigger.workItem.title}}',
              parentId: '{{trigger.workItem.id}}',
              acceptanceCriteria: ['Run {{run.id}} is linked'],
            },
            next: 'start',
            onFailure: 'stop',
          },
          start: {
            type: 'work',
            transition: {
              workItemId: '{{steps.make.workItemId}}',
              action: 'plan',
              reason: 'Made by {{workflow.id}}',
            },
            next: 'check',
          },
          check: {
            type: 'branch',
            cases: [
              {
                when: { field: 'steps.start.status', equals: 'todo' },
                next: 'stop',
              },
            ],
          },
          stop: { type: 'end', outcome: 'failed' },
        },
      }),
    ).toEqual([]);
  });

  it('wants exactly one of create and transition, and only known fields', () => {
    expect(
      pointers({
        start: 'both',
        steps: {
          both: {
            type: 'work',
            create: { type: 'task', title: 'A' },
            transition: { action: 'start' },
            next: 'neither',
          },
          neither: { type: 'work', next: 'unknown' },
          unknown: {
            type: 'work',
            transition: {
              workItemId: '{{steps.both.taskId}}',
              action: 'start',
            },
          },
        },
      }),
    ).toEqual([
      '/definition/steps/both',
      '/definition/steps/neither',
      '/definition/steps/unknown/transition/workItemId',
    ]);
  });

  it('assigns work, and reads the assignment', () => {
    expect(
      definitionProblems({
        start: 'assign',
        steps: {
          assign: {
            type: 'work',
            assign: {
              assignee: { kind: 'agent', id: '{{trigger.agent.id}}' },
              reason: 'Picked by {{workflow.id}}',
            },
            next: 'check',
          },
          check: {
            type: 'branch',
            cases: [
              {
                when: { field: 'steps.assign.assignmentId', exists: true },
                next: 'done',
              },
            ],
          },
          done: { type: 'end', outcome: 'succeeded' },
        },
      }),
    ).toEqual([]);
  });

  it('wants a version only for an agent, and one of the three', () => {
    expect(
      pointers({
        start: 'team',
        steps: {
          team: {
            type: 'work',
            assign: {
              assignee: { kind: 'team', id: 'x', versionId: 'y' },
              role: 'reviewer',
            },
            next: 'all',
          },
          all: {
            type: 'work',
            transition: { action: 'start' },
            assign: { assignee: { kind: 'person', id: 'x' } },
          },
        },
      }),
    ).toEqual([
      '/definition/steps/team/assign/assignee/versionId',
      '/definition/steps/all',
    ]);
  });

  it("keeps an issue's title out of work", () => {
    const problems = definitionProblems({
      start: 'make',
      steps: {
        make: {
          type: 'work',
          create: {
            type: 'bug',
            title: '{{trigger.issue.title}}',
            description: 'From {{trigger.issue.url}}',
          },
        },
      },
    });
    expect(problems).toEqual([
      {
        pointer: '/definition/steps/make/create/title',
        detail: expect.stringContaining('untrusted input'),
      },
    ]);
  });
});

describe('parallel steps', () => {
  const parallel = (
    branches: string[],
    extra: Record<string, unknown> = {},
  ) => ({ type: 'parallel' as const, branches, ...extra });

  it('accepts branches of their own, joined, and reads their results', () => {
    expect(
      definitionProblems({
        start: 'both',
        steps: {
          both: parallel(['review', 'tests'], {
            join: 'all',
            next: 'ship',
            onFailure: 'stop',
          }),
          review: task('reviewed'),
          reviewed: { type: 'wait', duration: 'PT1H' },
          tests: task(),
          ship: {
            ...task(),
            task: {
              agentId: AGENT,
              title: 'Ship {{steps.review.taskId}}',
              instructions: 'Decided by {{steps.both.branch}}.',
            },
          },
          stop: { type: 'end', outcome: 'failed' },
        },
      }),
    ).toEqual([]);
  });

  it('points at branches that are missing or the step itself', () => {
    expect(
      pointers({
        start: 'both',
        steps: { both: parallel(['both', 'gone']) },
      }),
    ).toEqual([
      '/definition/steps/both/branches/0',
      '/definition/steps/both/branches/1',
    ]);
  });

  it('refuses a step on two branches, or on a branch and the main path', () => {
    const shared = definitionProblems({
      start: 'both',
      steps: {
        both: parallel(['a', 'b']),
        a: task('common'),
        b: task('common'),
        common: task(),
      },
    });
    expect(shared).toEqual([
      {
        pointer: '/definition/steps/common',
        detail:
          "common is on both's branch a and on both's branch b: a branch's steps are its own.",
      },
    ]);
    const outside = definitionProblems({
      start: 'both',
      steps: {
        both: parallel(['a', 'b'], { next: 'a' }),
        a: task(),
        b: task(),
      },
    });
    expect(outside.map((problem) => problem.pointer)).toEqual([
      '/definition/steps/a',
    ]);
  });

  it('nests parallel steps at most 3 deep', () => {
    const steps: WorkflowDefinition['steps'] = {};
    for (let depth = 1; depth <= 4; depth += 1) {
      steps[`p${depth}`] = parallel([
        depth < 4 ? `p${depth + 1}` : 'x4',
        `y${depth}`,
      ]);
      steps[`y${depth}`] = task();
    }
    steps.x4 = task();
    expect(pointers({ start: 'p1', steps })).toEqual(['/definition/steps/p4']);
    delete steps.p4;
    delete steps.x4;
    delete steps.y4;
    steps.p3 = parallel(['x3', 'y3']);
    steps.x3 = task();
    expect(pointers({ start: 'p1', steps })).toEqual([]);
  });
});
