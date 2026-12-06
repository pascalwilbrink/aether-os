import { z } from 'zod';

/**
 * What a model policy sees (`data.aether.model.decision`, docs/policies.md,
 * Models): the model, and the call's IDs. Never the request (prompts are
 * APS's, in Hephaestus).
 */
export interface ModelPolicyContext {
  model: {
    provider: string;
    model: string;
    kind: 'chat' | 'embedding';
    /** An organization's own server (Ollama): outside the catalogue. */
    self_hosted: boolean;
  };
  metadata: {
    organization_id: string;
    /** Null for a check before any call (`POST …/model-policy-checks`). */
    project_id: string | null;
    agent_id: string | null;
    agent_version_id: string | null;
    /** The agent version's pin (Pylon's copy of Agora's versions); null for none or unknown. */
    policy_set_version_id: string | null;
    task_id: string | null;
    top_level_task_id: string | null;
    execution_id: string | null;
    session_id: string | null;
    /** `X-Aether-Purpose`: `agent`, `knowledge`, `judge`, … */
    purpose: string;
    timestamp: string;
  };
}

const zModelDecision = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('allow') }),
  z.object({
    decision: z.literal('audit'),
    reason: z.string().optional(),
    policy_id: z.string().optional(),
  }),
  z.object({
    decision: z.literal('deny'),
    reason: z.string().optional(),
    policy_id: z.string().optional(),
  }),
]);

export type ModelDecision = z.infer<typeof zModelDecision>;

/** OPA didn't decide (unreachable, no policy, a broken answer): the call is refused. */
export class ModelPolicyUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ModelPolicyUnavailableError';
  }
}

/** Whether a model may be called (`POLICY_DRIVER`). */
export abstract class ModelPolicies {
  /** Throws `ModelPolicyUnavailableError` when there's no decision. */
  abstract decide(context: ModelPolicyContext): Promise<ModelDecision>;
}

/** `POLICY_DRIVER=none`: every model allowed (a warning at startup). */
export class NoModelPolicies extends ModelPolicies {
  decide(): Promise<ModelDecision> {
    return Promise.resolve({ decision: 'allow' });
  }
}

export interface OpaModelPoliciesOptions {
  /** OPA's base URL, e.g. `http://localhost:8181`. */
  url: string;
  /** Per decision; past it the call is refused. */
  timeoutMs: number;
}

/**
 * Asks the platform's OPA: `POST /v1/data/aether/model/decision` with the
 * context as `input` (Themis's bundle: the base policy and the applicable
 * sets, strictest wins). No `result` (the policy isn't loaded), OPA not
 * answering, or an answer other than allow, audit or deny throws
 * `ModelPolicyUnavailableError`: failing closed, as Hephaestus does.
 */
export class OpaModelPolicies extends ModelPolicies {
  constructor(private readonly options: OpaModelPoliciesOptions) {
    super();
  }

  async decide(context: ModelPolicyContext): Promise<ModelDecision> {
    const url = new URL('/v1/data/aether/model/decision', this.options.url);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input: context }),
        signal: AbortSignal.timeout(this.options.timeoutMs),
        redirect: 'error',
      });
    } catch (error) {
      throw new ModelPolicyUnavailableError(
        `OPA didn't answer: ${(error as Error).message}`,
        { cause: error },
      );
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new ModelPolicyUnavailableError(
        `OPA answered HTTP ${response.status}: ${text.slice(0, 500)}`,
      );
    }
    let body: { result?: unknown };
    try {
      body = (await response.json()) as { result?: unknown };
    } catch (error) {
      throw new ModelPolicyUnavailableError("OPA's answer isn't JSON", {
        cause: error,
      });
    }
    if (body.result === undefined) {
      throw new ModelPolicyUnavailableError(
        'OPA has no decision at aether.model.decision (is the policy loaded?)',
      );
    }
    const parsed = zModelDecision.safeParse(body.result);
    if (!parsed.success) {
      throw new ModelPolicyUnavailableError(
        `aether.model.decision isn't allow, audit or deny: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  }
}
