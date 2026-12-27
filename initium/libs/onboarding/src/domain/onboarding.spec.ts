import {
  complete,
  invitationsPlan,
  keepsCreated,
  mayRun,
  newSteps,
  nextStep,
  OnboardingRuleError,
  PlanError,
  skip,
  slugify,
  structurePlan,
  withAddedSteps,
  withCreated,
  type OnboardingSteps,
} from './onboarding.js';

const withOrganization = (): OnboardingSteps => {
  const steps = newSteps();
  steps.organization = {
    status: 'done',
    organizationId: 'org-1',
    name: 'Acme',
    slug: 'acme',
  };
  return steps;
};

const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof OnboardingRuleError) return error.code;
    if (error instanceof PlanError) return error.pointer;
    throw error;
  }
  return null;
};

describe('onboarding rules', () => {
  it('starts every step pending, the organization first', () => {
    const steps = newSteps();
    expect(nextStep(steps)).toBe('organization');
    steps.organization.status = 'done';
    steps.project.status = 'in_progress';
    expect(nextStep(steps)).toBe('project');
    for (const step of [
      'structure',
      'project',
      'modelKey',
      'github',
      'invitations',
    ] as const) {
      steps[step].status = 'skipped';
    }
    expect(nextStep(steps)).toBeNull();
  });

  it('needs the organization before any other step', () => {
    expect(code(() => mayRun(newSteps(), 'project', false))).toBe(
      'ORGANIZATION_REQUIRED',
    );
    expect(mayRun(newSteps(), 'organization', false)).toBe(true);
  });

  it('repeats a done step only with the same plan, and replaces a model key', () => {
    const steps = withOrganization();
    expect(mayRun(steps, 'organization', true)).toBe(false);
    expect(code(() => mayRun(steps, 'organization', false))).toBe('STEP_DONE');
    steps.modelKey.status = 'done';
    expect(mayRun(steps, 'modelKey', false)).toBe(true);
    steps.structure.status = 'in_progress';
    expect(code(() => mayRun(steps, 'structure', false))).toBe(
      'STEP_PLAN_CHANGED',
    );
    expect(mayRun(steps, 'structure', true)).toBe(true);
    steps.project.status = 'skipped';
    expect(code(() => mayRun(steps, 'project', true))).toBe('STEP_DONE');
  });

  it('skips steps that haven’t started', () => {
    const steps = withOrganization();
    expect(skip(steps, 'project')).toBe(true);
    expect(skip(steps, 'project')).toBe(false);
    steps.structure.status = 'in_progress';
    expect(code(() => skip(steps, 'structure'))).toBe('STEP_IN_PROGRESS');
    steps.modelKey.status = 'done';
    expect(code(() => skip(steps, 'modelKey'))).toBe('STEP_DONE');
  });

  it('completes with the organization and nothing half done, skipping the rest', () => {
    expect(code(() => complete(newSteps()))).toBe('ORGANIZATION_REQUIRED');
    const steps = withOrganization();
    steps.invitations.status = 'in_progress';
    expect(code(() => complete(steps))).toBe('STEP_IN_PROGRESS');
    steps.invitations.status = 'done';
    expect(complete(steps)).toEqual([
      'structure',
      'modelKey',
      'github',
      'project',
    ]);
    expect(steps.project.status).toBe('skipped');
  });

  it('makes slugs from names', () => {
    expect(slugify('Research & Development')).toBe('research-development');
    expect(slugify('  Café Team  ')).toBe('cafe-team');
    expect(slugify('AI')).toBeNull();
    expect(slugify('x'.repeat(80))).toHaveLength(63);
  });

  it('plans the structure: unique keys and slugs, teams in its departments', () => {
    const plan = structurePlan({
      departments: [
        { key: 'eng', name: 'Engineering' },
        { key: 'ops', name: 'Operations', slug: 'ops-team' },
      ],
      teams: [{ key: 'web', name: 'Web', departmentKeys: ['eng', 'eng'] }],
    });
    expect(plan.departments.map((d) => d.slug)).toEqual([
      'engineering',
      'ops-team',
    ]);
    expect(plan.teams[0]).toMatchObject({
      slug: 'web',
      departmentKeys: ['eng'],
    });

    expect(
      code(() =>
        structurePlan({
          departments: [
            { key: 'a', name: 'Sales' },
            { key: 'b', name: 'sales' },
          ],
          teams: [],
        }),
      ),
    ).toBe('/departments/1/slug');
    expect(
      code(() =>
        structurePlan({
          departments: [],
          teams: [{ key: 'web', name: 'Web', departmentKeys: ['eng'] }],
        }),
      ),
    ).toBe('/teams/0/departmentKeys/0');
    expect(
      code(() =>
        structurePlan({ departments: [{ key: 'a', name: 'IT' }], teams: [] }),
      ),
    ).toBe('/departments/0/slug');
  });

  it('plans invitations: addresses in lowercase and unique, departments of a done structure', () => {
    const steps = withOrganization();
    expect(
      code(() =>
        invitationsPlan(steps, [
          { name: 'Ada', email: 'Ada@Example.com', role: 'member' },
          { name: 'Ada', email: 'ada@example.com ', role: 'admin' },
        ]),
      ),
    ).toBe('/invitations/1/email');
    expect(
      code(() =>
        invitationsPlan(steps, [
          {
            name: 'Ada',
            email: 'ada@example.com',
            role: 'member',
            departmentKeys: ['eng'],
          },
        ]),
      ),
    ).toBe('/invitations/0/departmentKeys/0');
    steps.structure = {
      status: 'done',
      departments: [
        {
          key: 'eng',
          name: 'Engineering',
          slug: 'engineering',
          description: '',
          departmentId: 'd-1',
        },
      ],
      teams: [],
    };
    expect(
      invitationsPlan(steps, [
        {
          name: ' Ada ',
          email: 'Ada@Example.com',
          role: 'member',
          departmentKeys: ['eng'],
        },
      ]),
    ).toEqual([
      {
        name: 'Ada',
        email: 'ada@example.com',
        role: 'member',
        departmentKeys: ['eng'],
        personId: null,
        invitationId: null,
        membershipId: null,
        outcome: 'pending',
      },
    ]);
  });

  it('lets a half-done plan change what it hasn’t created yet', () => {
    const stored = [
      { key: 'eng', slug: 'engineering', departmentId: 'd-1' },
      { key: 'ops', slug: 'operations', departmentId: null },
    ];
    const corrected = [
      { key: 'eng', slug: 'engineering', departmentId: null },
      { key: 'ops', slug: 'operations-2', departmentId: null },
    ];
    expect(keepsCreated(stored, corrected, 'key', 'departmentId')).toBe(true);
    expect(withCreated(stored, corrected, 'key', ['departmentId'])).toEqual([
      { key: 'eng', slug: 'engineering', departmentId: 'd-1' },
      { key: 'ops', slug: 'operations-2', departmentId: null },
    ]);
    expect(
      keepsCreated(
        stored,
        [{ key: 'eng', slug: 'eng', departmentId: null }],
        'key',
        'departmentId',
      ),
    ).toBe(false);
  });

  it('gives rows made before the GitHub step one, skipped once they’re over', () => {
    const { github: _github, ...old } = newSteps();
    const open = withAddedSteps(old as OnboardingSteps, 'in_progress');
    expect(open.github.status).toBe('pending');
    const closed = withAddedSteps(old as OnboardingSteps, 'completed');
    expect(closed.github.status).toBe('skipped');
  });
});
