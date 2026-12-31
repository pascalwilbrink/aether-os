import type { AgentsService } from '@pylon/agents';
import type { ModelCatalogService } from '@pylon/catalog';
import type { ProviderKeys } from '@pylon/keys';
import type {
  BudgetsService,
  CallContext,
  ModelCallsService,
} from '@pylon/usage';

import { ModelGateway } from './model-gateway.js';
import {
  type ModelDecision,
  ModelPolicies,
  type ModelPolicyContext,
  ModelPolicyUnavailableError,
} from './model-policies.js';

class ScriptedPolicies extends ModelPolicies {
  answer: ModelDecision | Error = { decision: 'allow' };
  seen: ModelPolicyContext[] = [];

  decide(context: ModelPolicyContext): Promise<ModelDecision> {
    this.seen.push(context);
    return this.answer instanceof Error
      ? Promise.reject(this.answer)
      : Promise.resolve(this.answer);
  }
}

const context: CallContext = {
  organizationId: 'org-1',
  projectId: 'project-1',
  taskId: 'task-1',
  taskTreeId: 'tree-1',
  agentId: 'agent-1',
  agentVersionId: 'version-1',
  sessionId: null,
  apiKeyId: null,
  executionId: 'execution-1',
  caller: 'sa-1',
  purpose: 'agent',
};

describe('ModelGateway, model policy', () => {
  let policies: ScriptedPolicies;
  let budgetsChecked: number;
  let pin: { known: boolean; policySetVersionId: string | null };
  let gateway: ModelGateway;

  beforeEach(() => {
    policies = new ScriptedPolicies();
    budgetsChecked = 0;
    pin = { known: true, policySetVersionId: 'set-version-1' };
    const catalog = {
      entryFor: () =>
        Promise.resolve({ kind: 'chat', status: 'active', price: null }),
    } as unknown as ModelCatalogService;
    const budgets = {
      exhausted: () => {
        budgetsChecked += 1;
        return Promise.resolve(null);
      },
    } as unknown as BudgetsService;
    const keys = {
      keyFor: () => Promise.resolve({ source: 'organization', value: 'k' }),
    } as unknown as ProviderKeys;
    const agents = {
      pinOf: () => Promise.resolve(pin),
    } as unknown as AgentsService;
    gateway = new ModelGateway(
      catalog,
      budgets,
      {} as ModelCallsService,
      keys,
      policies,
      agents,
    );
  });

  it('asks with the model and the call’s IDs, the version’s pin included', async () => {
    await gateway.prepare(context, 'chat', 'anthropic', 'claude-x');
    expect(policies.seen).toEqual([
      {
        model: {
          provider: 'anthropic',
          model: 'claude-x',
          kind: 'chat',
          self_hosted: false,
        },
        metadata: {
          organization_id: 'org-1',
          project_id: 'project-1',
          agent_id: 'agent-1',
          agent_version_id: 'version-1',
          policy_set_version_id: 'set-version-1',
          task_id: 'task-1',
          top_level_task_id: 'tree-1',
          execution_id: 'execution-1',
          session_id: null,
          purpose: 'agent',
          timestamp: expect.any(String) as string,
        },
      },
    ]);
  });

  it('refuses a denied model with 403 MODEL_NOT_ALLOWED, before the budgets', async () => {
    policies.answer = {
      decision: 'deny',
      reason: 'EU models only.',
      policy_id: 'themis:set/v1',
    };
    await expect(
      gateway.prepare(context, 'chat', 'anthropic', 'claude-x'),
    ).rejects.toMatchObject({
      status: 403,
      code: 'MODEL_NOT_ALLOWED',
      message: 'EU models only.',
      extensions: { policyId: 'themis:set/v1' },
    });
    expect(budgetsChecked).toBe(0);
  });

  it('refuses the call when OPA doesn’t decide (503)', async () => {
    policies.answer = new ModelPolicyUnavailableError('down');
    await expect(
      gateway.prepare(context, 'chat', 'anthropic', 'claude-x'),
    ).rejects.toMatchObject({ status: 503, code: 'POLICY_UNAVAILABLE' });
  });

  it('lets an audited model through', async () => {
    policies.answer = { decision: 'audit', reason: 'Watched.' };
    await expect(
      gateway.prepare(context, 'chat', 'anthropic', 'claude-x'),
    ).resolves.toMatchObject({ provider: 'anthropic', model: 'claude-x' });
  });

  it('asks without a pin for a version it hasn’t seen, or a call without one', async () => {
    pin = { known: false, policySetVersionId: null };
    await gateway.prepare(context, 'chat', 'anthropic', 'claude-x');
    await gateway.prepare(
      { ...context, agentId: null, agentVersionId: null, taskId: null },
      'embedding',
      'ollama',
      'nomic',
    );
    expect(
      policies.seen.map((seen) => [
        seen.metadata.policy_set_version_id,
        seen.model.self_hosted,
      ]),
    ).toEqual([
      [null, false],
      [null, true],
    ]);
  });

  it('checks a model before any call: no project, the given pin, changing nothing', async () => {
    policies.answer = {
      decision: 'deny',
      reason: 'EU models only.',
      policy_id: 'themis:set/v1',
    };
    await expect(
      gateway.checkModelPolicy('org-1', {
        provider: 'anthropic',
        model: 'claude-x',
        agentId: 'agent-1',
        policySetVersionId: 'pin-9',
      }),
    ).resolves.toEqual({
      decision: 'deny',
      policyId: 'themis:set/v1',
      reason: 'EU models only.',
    });
    expect(policies.seen.at(-1)).toMatchObject({
      model: { provider: 'anthropic', model: 'claude-x', kind: 'chat' },
      metadata: {
        organization_id: 'org-1',
        project_id: null,
        agent_id: 'agent-1',
        agent_version_id: null,
        policy_set_version_id: 'pin-9',
        task_id: null,
        purpose: 'check',
      },
    });
    expect(budgetsChecked).toBe(0);

    policies.answer = { decision: 'allow' };
    await expect(
      gateway.checkModelPolicy('org-1', { provider: 'openai', model: 'gpt-x' }),
    ).resolves.toEqual({ decision: 'allow', policyId: null, reason: null });

    policies.answer = new ModelPolicyUnavailableError('down');
    await expect(
      gateway.checkModelPolicy('org-1', { provider: 'openai', model: 'gpt-x' }),
    ).rejects.toMatchObject({ status: 503, code: 'POLICY_UNAVAILABLE' });
  });
});
