import type { ProvisioningPlan } from './plan-gateway.js';
import {
  ApplicationPlanError,
  applicationSteps,
  filled,
  planProject,
  resultKey,
} from './steps.js';

const step = (
  key: string,
  service: string,
  type: string,
  projectId: string | null = null,
) => ({
  key,
  origin: key,
  service,
  type,
  request: { name: key },
  dependsOn: [],
  projectId,
});

const plan = (
  steps: ReturnType<typeof step>[],
  projectId: string | null = null,
) => ({ id: 'p', projectId, steps }) as unknown as ProvisioningPlan;

describe('applicationSteps', () => {
  it('puts the repository link right after the plan’s project', () => {
    const steps = applicationSteps(
      plan([
        step('project', 'polis', 'project'),
        step('builder', 'agora', 'agent'),
        step('setup', 'hephaestus', 'task', '$ref:steps.project.id'),
      ]),
      { serviceAccountId: 'sa', repositoryId: 'repo' },
    );
    expect(steps.map((s) => s.key)).toEqual([
      'project',
      'access',
      'repository',
      'builder',
      'setup',
    ]);
    expect(steps[1]).toMatchObject({
      service: 'polis',
      type: 'project-role',
      projectId: '$ref:steps.project.id',
      request: { subject: 'sa', role: 'editor' },
    });
    expect(steps[2]).toMatchObject({
      projectId: '$ref:steps.project.id',
      request: { repositoryId: 'repo' },
    });
    expect(steps[4].request).toMatchObject({
      serviceAccountId: 'sa',
      repository: { linkId: '$ref:steps.repository.id' },
    });
  });

  it('links first for an existing project', () => {
    const steps = applicationSteps(
      plan([step('setup', 'hephaestus', 'task', 'p1')], 'p1'),
      { serviceAccountId: 'sa', repositoryId: 'repo' },
    );
    expect(steps.map((s) => s.key)).toEqual(['access', 'repository', 'setup']);
    expect(steps[1].projectId).toBe('p1');
  });

  it('creates a new repository before linking it', () => {
    const steps = applicationSteps(
      plan([
        step('project', 'polis', 'project'),
        step('setup', 'hephaestus', 'task', '$ref:steps.project.id'),
      ]),
      {
        serviceAccountId: 'sa',
        newRepository: { installationId: 'i', name: 'site' },
      },
    );
    expect(steps.map((s) => s.key)).toEqual([
      'project',
      'access',
      'newRepository',
      'repository',
      'setup',
    ]);
    expect(steps[2]).toMatchObject({
      service: 'proxenos',
      type: 'repository',
      projectId: null,
      request: { installationId: 'i', name: 'site' },
    });
    expect(steps[3].request).toEqual({
      repositoryId: '$ref:steps.newRepository.id',
    });
    expect(steps[4].request).toMatchObject({
      repository: { linkId: '$ref:steps.repository.id' },
    });
  });

  it('refuses what it can’t apply', () => {
    expect(() =>
      applicationSteps(plan([step('setup', 'hephaestus', 'task', 'p1')]), {}),
    ).toThrow(ApplicationPlanError);
    expect(() =>
      applicationSteps(plan([step('a', 'agora', 'agent')]), {
        repositoryId: 'repo',
      }),
    ).toThrow(/nothing to link/);
    expect(() =>
      applicationSteps(plan([step('x', 'themis', 'policy-set')]), {}),
    ).toThrow(/can't apply/);
  });
});

describe('planProject', () => {
  it('is the setup task’s, the plan’s or its only project step', () => {
    expect(planProject(plan([step('s', 'hephaestus', 'task', 'p2')]))).toBe(
      'p2',
    );
    expect(planProject(plan([], 'p3'))).toBe('p3');
    expect(planProject(plan([step('web', 'polis', 'project')]))).toBe(
      '$ref:steps.web.id',
    );
    expect(planProject(plan([]))).toBeNull();
  });
});

describe('filled', () => {
  it('fills in references, deeply', () => {
    const results = new Map([['a.b', 'id-1']]);
    expect(
      filled(
        { x: '$ref:steps.a.b.id', list: ['$ref:steps.a.b.id', 2], y: 'text' },
        results,
      ),
    ).toEqual({ x: 'id-1', list: ['id-1', 2], y: 'text' });
    expect(() => filled('$ref:steps.c.id', results)).toThrow(/isn't done/);
  });

  it('fills in another field recorded for a step (a skill’s name)', () => {
    const results = new Map([
      ['skill', 'id-1'],
      [resultKey('skill', 'name'), 'research-work-items'],
    ]);
    expect(
      filled({ skills: [{ name: '$ref:steps.skill.name' }] }, results),
    ).toEqual({ skills: [{ name: 'research-work-items' }] });
    expect(() => filled('$ref:steps.skill.slug', results)).toThrow(
      /has no slug/,
    );
  });
});
