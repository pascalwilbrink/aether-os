import type { Composition } from '@archeion/composition';

import {
  buildPlan,
  SETUP_AGENT_KEY,
  stepRef,
  type PlanRoot,
} from './build-plan.js';

const root: PlanRoot = {
  versionId: '0190a000-0000-7000-8000-000000000001',
  name: 'laravel-application',
  version: '1.0.0',
  displayName: 'Laravel application',
  status: 'published',
};

const agentId = '0190a000-0000-7000-8000-0000000000a1';
const projectId = '0190a000-0000-7000-8000-0000000000b1';

function composition(
  resources: Composition['resources'],
  withFiles = true,
): Composition {
  return {
    nodes: [],
    resources,
    files: withFiles
      ? [
          {
            path: 'composer.json',
            origin: 'app',
            bytes: new TextEncoder().encode('{}'),
            conflicts: 'refuse',
            sha256: 'a'.repeat(64),
          },
        ]
      : [],
    inputsSha256: 'b'.repeat(64),
    outputSha256: 'c'.repeat(64),
  };
}

const project = {
  key: 'project',
  origin: 'project',
  service: 'polis' as const,
  type: 'project',
  request: { name: 'Shop', slug: 'shop', description: '' },
  dependsOn: [],
};
const builder = {
  key: 'builder',
  origin: 'builder',
  service: 'agora' as const,
  type: 'agent',
  request: { name: 'Builder', description: '' },
  dependsOn: [],
};

describe('buildPlan', () => {
  it('orders a new project, the resources, then the setup task scaffolding the root', () => {
    const plan = buildPlan(
      composition([builder]),
      root,
      { appName: 'Shop' },
      { title: 'Set up Shop', instructions: 'Run composer.', agent: 'builder' },
      { project: { name: 'Shop', slug: 'shop', description: '' } },
    );
    if ('problems' in plan) throw new Error(JSON.stringify(plan.problems));
    expect(plan.steps.map((step) => step.key)).toEqual([
      'project',
      'builder',
      'setup',
    ]);
    expect(plan.steps[2]).toEqual({
      key: 'setup',
      origin: '',
      service: 'hephaestus',
      type: 'task',
      request: {
        title: 'Set up Shop',
        description: 'Run composer.',
        agentId: stepRef('builder'),
        scaffold: {
          templateVersionId: root.versionId,
          parameters: { appName: 'Shop' },
          inputsSha256: 'b'.repeat(64),
        },
      },
      dependsOn: ['project', 'builder'],
      projectId: stepRef('project'),
    });
    expect(plan.files).toEqual([
      {
        path: 'composer.json',
        origin: 'app',
        sizeBytes: 2,
        sha256: 'a'.repeat(64),
        conflicts: 'refuse',
      },
    ]);
  });

  it('uses the composition’s one project, an existing project and a chosen agent', () => {
    const own = buildPlan(composition([project]), root, {}, null, {
      setupAgentId: agentId,
    });
    if ('problems' in own) throw new Error('refused');
    const setup = own.steps.at(-1)!;
    expect(setup.projectId).toBe(stepRef('project'));
    expect(setup.dependsOn).toEqual(['project']);
    expect(setup.request).toMatchObject({
      title: 'Set up Laravel application',
      agentId,
    });

    const existing = buildPlan(composition([]), root, {}, null, {
      projectId,
      setupAgentId: agentId,
    });
    if ('problems' in existing) throw new Error('refused');
    expect(existing.steps).toHaveLength(1);
    expect(existing.steps[0].projectId).toBe(projectId);
    expect(existing.steps[0].dependsOn).toEqual([]);
  });

  it('makes its own setup agent, before the task, when asked', () => {
    const setupAgent = {
      origin: 'setup-agent@1.0.0',
      request: { name: 'Setup agent', description: 'Finishes it.' },
    };
    const plan = buildPlan(composition([project]), root, {}, null, {
      setupAgent,
    });
    if ('problems' in plan) throw new Error(JSON.stringify(plan.problems));
    expect(plan.steps.map((step) => step.key)).toEqual([
      'project',
      SETUP_AGENT_KEY,
      'setup',
    ]);
    expect(plan.steps[1]).toEqual({
      key: SETUP_AGENT_KEY,
      origin: 'setup-agent@1.0.0',
      service: 'agora',
      type: 'agent',
      request: setupAgent.request,
      dependsOn: [],
      projectId: null,
    });
    expect(plan.steps[2].request).toMatchObject({
      agentId: stepRef(SETUP_AGENT_KEY),
    });
    expect(plan.steps[2].dependsOn).toEqual(['project', SETUP_AGENT_KEY]);

    // Not for a root whose setup runs its own agent, nor without files.
    const own = buildPlan(
      composition([builder]),
      root,
      {},
      { title: 'Set up', instructions: 'Go.', agent: 'builder' },
      { projectId, setupAgent },
    );
    expect('problems' in own && own.problems.map((p) => p.path)).toEqual([
      'setupAgent',
    ]);
    const none = buildPlan(composition([project], false), root, {}, null, {
      setupAgent,
    });
    expect('problems' in none && none.problems.map((p) => p.path)).toEqual([
      'setupAgent',
    ]);
  });

  it('makes no setup task without files', () => {
    const plan = buildPlan(composition([project], false), root, {}, null, {});
    if ('problems' in plan) throw new Error('refused');
    expect(plan.steps.map((step) => step.key)).toEqual(['project']);
    expect(plan.files).toEqual([]);
  });

  it('refuses every problem at once', () => {
    const plan = buildPlan(
      composition([project, { ...project, key: 'setup', origin: 'setup' }]),
      root,
      {},
      { title: 'x', instructions: 'y', agent: 'builder' },
      { project: { name: 'A', slug: 'a', description: '' } },
    );
    expect('problems' in plan && plan.problems.map((p) => p.path)).toEqual([
      'project',
      'setup',
      'archeion.yaml#spec.setup.agent',
    ]);

    const nothing = buildPlan(
      composition([]),
      { ...root, status: 'draft' },
      {},
      null,
      {},
    );
    expect(
      'problems' in nothing && nothing.problems.map((p) => p.path),
    ).toEqual(['source', 'projectId', 'setupAgentId']);
  });

  describe('resources in a project', () => {
    const automation = {
      key: 'work',
      origin: 'work',
      service: 'kairos' as const,
      type: 'automation',
      request: {
        name: 'Work for the builder',
        trigger: { type: 'ergon.work-assigned', agentId: stepRef('builder') },
        action: {},
      },
      dependsOn: ['builder'],
    };

    it('puts an automation in the plan’s project, after it', () => {
      const plan = buildPlan(
        composition([builder, automation], false),
        root,
        {},
        null,
        { project: { name: 'Shop', slug: 'shop', description: '' } },
      );
      if ('problems' in plan) throw new Error(JSON.stringify(plan.problems));
      expect(plan.steps[2]).toMatchObject({
        key: 'work',
        projectId: stepRef('project'),
        dependsOn: ['project', 'builder'],
      });
    });

    it('moves it behind a project the composition makes after it', () => {
      const plan = buildPlan(
        composition([automation, builder, project], false),
        root,
        {},
        null,
        {},
      );
      if ('problems' in plan) throw new Error(JSON.stringify(plan.problems));
      expect(plan.steps.map((step) => step.key)).toEqual([
        'builder',
        'project',
        'work',
      ]);
      expect(plan.steps[2].projectId).toBe(stepRef('project'));
    });

    it('takes an existing project', () => {
      const plan = buildPlan(
        composition([builder, automation], false),
        root,
        {},
        null,
        { projectId },
      );
      if ('problems' in plan) throw new Error(JSON.stringify(plan.problems));
      expect(plan.steps[1]).toMatchObject({
        projectId,
        dependsOn: ['builder'],
      });
    });

    it('refuses one without a project', () => {
      const plan = buildPlan(
        composition([builder, automation], false),
        root,
        {},
        null,
        {},
      );
      expect(plan).toEqual({
        problems: [
          {
            path: 'projectId',
            message:
              'kairos automations belong in a project: name one (projectId) or make one (project).',
          },
        ],
      });
    });

    it('puts a project policy set in the plan’s project, and no other', () => {
      const policySet = (key: string, scope: string) => ({
        key,
        origin: key,
        service: 'themis' as const,
        type: 'policy-set',
        request: { name: key, scope },
        dependsOn: [],
      });
      const plan = buildPlan(
        composition(
          [policySet('org', 'organization'), policySet('mine', 'project')],
          false,
        ),
        root,
        {},
        null,
        { projectId },
      );
      if ('problems' in plan) throw new Error(JSON.stringify(plan.problems));
      expect(plan.steps.map((step) => [step.key, step.projectId])).toEqual([
        ['org', null],
        ['mine', projectId],
      ]);
      const alone = buildPlan(
        composition([policySet('org', 'organization')], false),
        root,
        {},
        null,
        {},
      );
      expect('problems' in alone).toBe(false);
    });
  });
});
