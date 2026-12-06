import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import { AgentsService } from '@pylon/agents';
import {
  type CatalogEntry,
  isSelfHosted,
  ModelCatalogService,
  ModelEndpointUnavailableError,
  ModelNotAvailableError,
  ModelRetiredError,
  type ModelKind,
} from '@pylon/catalog';
import { ProblemException, SecretStoreUnavailableError } from '@pylon/core';
import { ProviderKeys, type ProviderKey } from '@pylon/keys';
import {
  BudgetsService,
  type CallContext,
  ModelCallsService,
} from '@pylon/usage';

import {
  ModelPolicies,
  type ModelDecision,
  type ModelPolicyContext,
  ModelPolicyUnavailableError,
} from './model-policies.js';
import type { MeteredUsage } from './usage-meters.js';

/** A call Pylon agreed to make: its key, and the price to record it at. */
export interface PreparedCall {
  kind: ModelKind;
  provider: string;
  model: string;
  key: ProviderKey;
  price: CatalogEntry['price'];
}

/** The provider didn't answer, or its server isn't one Pylon will call (502). */
export function providerUnavailable(message: string): ProblemException {
  return new ProblemException(502, 'PROVIDER_UNAVAILABLE', message);
}

/**
 * The checks before every call and the metering after it (docs/pylon.md,
 * Model calls): the model (in the catalogue and not retired, of the right
 * kind; an organization's own server's models aren't in it), the model
 * policy (docs/policies.md, Models: `403 MODEL_NOT_ALLOWED`, or `503
 * POLICY_UNAVAILABLE` when OPA doesn't decide), the budgets
 * (`402 BUDGET_EXHAUSTED`, naming the narrowest that ran out), the key;
 * then the call is recorded, priced at the catalogue's price when it was
 * made, and the budgets' thresholds checked.
 */
@Injectable()
export class ModelGateway {
  private readonly logger = new Logger(ModelGateway.name);

  constructor(
    private readonly catalog: ModelCatalogService,
    private readonly budgets: BudgetsService,
    private readonly calls: ModelCallsService,
    private readonly keys: ProviderKeys,
    private readonly policies: ModelPolicies,
    private readonly agents: AgentsService,
  ) {}

  async prepare(
    context: CallContext,
    kind: ModelKind,
    provider: string,
    model: string,
  ): Promise<PreparedCall> {
    const entry = isSelfHosted(provider)
      ? null
      : await this.catalog.entryFor(provider, model, new Date());
    if (entry?.status === 'retired') {
      throw new ModelRetiredError(provider, model);
    }
    // Embeddings only with the catalogue's embedding models; a chat model
    // outside the catalogue (from before it) is called unpriced.
    if (
      entry
        ? entry.kind !== kind
        : kind === 'embedding' && !isSelfHosted(provider)
    ) {
      throw new ModelNotAvailableError(provider, model);
    }
    await this.checkPolicy(context, kind, provider, model);
    const exhausted = await this.budgets.exhausted(context);
    if (exhausted) {
      throw new ProblemException(
        402,
        'BUDGET_EXHAUSTED',
        `The ${exhausted.scope.replace('_', ' ')} budget ran out.`,
        { budget: exhausted },
      );
    }
    let key: ProviderKey;
    try {
      key = await this.keys.keyFor(
        context.organizationId,
        provider,
        context.agentId,
      );
    } catch (error) {
      if (error instanceof SecretStoreUnavailableError) {
        this.logger.warn(`No key read: ${error.message}`);
        throw new ServiceUnavailableException(
          "Provider keys can't be read right now (OpenBao).",
        );
      }
      if (error instanceof ModelEndpointUnavailableError) {
        throw providerUnavailable(error.message);
      }
      throw error;
    }
    return { kind, provider, model, key, price: entry?.price ?? null };
  }

  /**
   * Whether policy allows the model for this call (Themis's sets through
   * OPA: the base, the organization's, the project's, and the agent
   * version's pin). A denial is never replaced by another model.
   */
  private async checkPolicy(
    context: CallContext,
    kind: ModelKind,
    provider: string,
    model: string,
  ): Promise<void> {
    const decision = await this.decide(
      await this.policyContext(context, kind, provider, model),
      "Model policy can't be checked right now, so the call isn't made.",
    );
    if (decision.decision === 'deny') {
      throw new ProblemException(
        403,
        'MODEL_NOT_ALLOWED',
        decision.reason ?? `Policy doesn't allow ${provider}/${model} here.`,
        { policyId: decision.policy_id ?? null },
      );
    }
    if (decision.decision === 'audit') {
      this.logger.warn(
        `Model policy audit: ${provider}/${model} in project ${context.projectId}${decision.reason ? `: ${decision.reason}` : ''}`,
      );
    }
  }

  /**
   * What model policy decides about a model before any call (Agora, before
   * it creates an agent version: `POST …/model-policy-checks`): the base,
   * the organization's sets and the given pin, without a project. Changes
   * nothing; `503 POLICY_UNAVAILABLE` when there's no decision.
   */
  async checkModelPolicy(
    organizationId: string,
    request: {
      provider: string;
      model: string;
      kind?: ModelKind;
      agentId?: string | null;
      agentVersionId?: string | null;
      policySetVersionId?: string | null;
    },
  ): Promise<{
    decision: ModelDecision['decision'];
    policyId: string | null;
    reason: string | null;
  }> {
    const decision = await this.decide(
      {
        model: {
          provider: request.provider,
          model: request.model,
          kind: request.kind ?? 'chat',
          self_hosted: isSelfHosted(request.provider),
        },
        metadata: {
          organization_id: organizationId,
          project_id: null,
          agent_id: request.agentId ?? null,
          agent_version_id: request.agentVersionId ?? null,
          policy_set_version_id: request.policySetVersionId ?? null,
          task_id: null,
          top_level_task_id: null,
          execution_id: null,
          session_id: null,
          purpose: 'check',
          timestamp: new Date().toISOString(),
        },
      },
      "Model policy can't be checked right now.",
    );
    return decision.decision === 'allow'
      ? { decision: 'allow', policyId: null, reason: null }
      : {
          decision: decision.decision,
          policyId: decision.policy_id ?? null,
          reason: decision.reason ?? null,
        };
  }

  /** OPA's decision; `503 POLICY_UNAVAILABLE` without one. */
  private decide(
    context: ModelPolicyContext,
    unavailable: string,
  ): Promise<ModelDecision> {
    return this.policies.decide(context).catch((error: unknown) => {
      if (!(error instanceof ModelPolicyUnavailableError)) throw error;
      this.logger.warn(`No model policy decision: ${error.message}`);
      throw new ProblemException(503, 'POLICY_UNAVAILABLE', unavailable);
    });
  }

  private async policyContext(
    context: CallContext,
    kind: ModelKind,
    provider: string,
    model: string,
  ): Promise<ModelPolicyContext> {
    let pin: string | null = null;
    if (context.agentVersionId) {
      const known = await this.agents.pinOf(
        context.organizationId,
        context.agentVersionId,
      );
      if (!known.known) {
        // A version published before Pylon kept them: its pinned set (if
        // any) can't apply here (docs/policies.md, Models).
        this.logger.warn(
          `Agent version ${context.agentVersionId} isn't in Pylon's copy: model policy without its pin`,
        );
      }
      pin = known.policySetVersionId;
    }
    return {
      model: { provider, model, kind, self_hosted: isSelfHosted(provider) },
      metadata: {
        organization_id: context.organizationId,
        project_id: context.projectId,
        agent_id: context.agentId,
        agent_version_id: context.agentVersionId,
        policy_set_version_id: pin,
        task_id: context.taskId,
        top_level_task_id: context.taskTreeId,
        execution_id: context.executionId,
        session_id: context.sessionId,
        purpose: context.purpose,
        timestamp: new Date().toISOString(),
      },
    };
  }

  /**
   * Records a call that reached the provider, and checks the budgets'
   * thresholds. Never throws: the answer has gone to the caller already.
   */
  async finish(
    context: CallContext,
    call: PreparedCall,
    usage: MeteredUsage,
  ): Promise<{ costUsd: string | null }> {
    try {
      const recorded = await this.calls.record(context, {
        kind: call.kind,
        provider: call.provider,
        model: call.model,
        keySource: call.key.source,
        price: call.price,
        tokens: usage.tokens,
        finishReason: usage.finishReason,
      });
      await this.budgets.afterCall(context);
      return recorded;
    } catch (error) {
      this.logger.error(
        `Recording a ${call.provider}/${call.model} call failed`,
        error instanceof Error ? error.stack : String(error),
      );
      return { costUsd: null };
    }
  }
}
