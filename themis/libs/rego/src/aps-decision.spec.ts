import { apsDecisionProblem } from './aps-decision.js';

describe('apsDecisionProblem', () => {
  it('takes only allow, audit and deny at model', () => {
    expect(apsDecisionProblem({ decision: 'deny' }, 'model')).toBeNull();
    expect(
      apsDecisionProblem(
        { decision: 'redact', redactions: [{ field: 'a', strategy: 'mask' }] },
        'model',
      ),
    ).toMatch(/allow, audit or deny/);
  });

  it('takes only allow, audit and require_approval at approval', () => {
    expect(
      apsDecisionProblem(
        { decision: 'require_approval', reason: 'Main needs a person.' },
        'approval',
      ),
    ).toBeNull();
    expect(apsDecisionProblem({ decision: 'allow' }, 'approval')).toBeNull();
    expect(apsDecisionProblem({ decision: 'deny' }, 'approval')).toMatch(
      /allow, audit or require_approval/,
    );
    expect(
      apsDecisionProblem(
        { decision: 'require_approval', reason: 1 },
        'approval',
      ),
    ).toMatch(/reason/);
    expect(
      apsDecisionProblem({ decision: 'require_approval' }, 'output'),
    ).not.toBeNull();
  });

  it.each([
    { decision: 'allow' },
    { decision: 'audit', reason: 'Look.' },
    { decision: 'deny', reason: 'No.', halt: true },
    {
      decision: 'redact',
      redactions: [
        { field: 'messages.*.content', strategy: 'mask' },
        { field: 'arguments', strategy: 'replace', pattern: 'sk-\\d+' },
      ],
    },
    {
      decision: 'transform',
      transformation: {
        operations: [{ op: 'append', field: 'messages.0.content', value: '!' }],
      },
      redactions: [{ field: 'arguments.token', strategy: 'remove' }],
    },
  ])('accepts %j', (decision) => {
    expect(apsDecisionProblem(decision)).toBeNull();
  });

  it.each([
    ['not an object', 'deny', /not an object/],
    ['a reason that is not text', { decision: 'deny', reason: 1 }, /reason/],
    ['a halt that is not a boolean', { decision: 'deny', halt: 'yes' }, /halt/],
    ['no redactions', { decision: 'redact', redactions: [] }, /non-empty/],
    [
      'a replace without a pattern',
      { decision: 'redact', redactions: [{ field: 'x', strategy: 'replace' }] },
      /redaction 0/,
    ],
    [
      'an unknown strategy',
      { decision: 'redact', redactions: [{ field: 'x', strategy: 'hide' }] },
      /redaction 0/,
    ],
    [
      'a transform without operations',
      { decision: 'transform', transformation: {} },
      /operations/,
    ],
    [
      'an operation without a value',
      {
        decision: 'transform',
        transformation: { operations: [{ op: 'set', field: 'x' }] },
      },
      /operation 0/,
    ],
    ['another decision', { decision: 'maybe' }, /must be/],
  ])('refuses %s', (_, decision, problem) => {
    expect(apsDecisionProblem(decision)).toMatch(problem);
  });
});
