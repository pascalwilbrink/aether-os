import {
  PolicyEvaluationError,
  type InputPolicy,
  type OutputPolicy,
  type PolicyDecision,
  type ToolCallPolicy,
} from './aps/index.js';
import { z } from 'zod';

import type { InterceptionPoint } from './policy-checks.js';

/**
 * A decision as OPA returns it (the APS decision schema). Anything else is an
 * evaluation error, so a policy that returns the wrong shape denies.
 */
const zRedaction = z
  .object({
    field: z.string().min(1),
    strategy: z.enum(['mask', 'remove', 'replace']),
    replacement: z.string().optional(),
    pattern: z.string().optional(),
  })
  .refine((r) => r.strategy !== 'replace' || r.pattern !== undefined, {
    message: "a 'replace' redaction needs a pattern",
  });

const zDecision = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('allow') }),
  z.object({
    decision: z.literal('deny'),
    reason: z.string().optional(),
    policy_id: z.string().optional(),
    halt: z.boolean().optional(),
  }),
  z.object({ decision: z.literal('audit'), reason: z.string().optional() }),
  z.object({
    decision: z.literal('redact'),
    redactions: z.array(zRedaction).min(1),
    policy_id: z.string().optional(),
  }),
  z.object({
    decision: z.literal('transform'),
    transformation: z.object({
      operations: z.array(
        z.object({
          op: z.enum(['set', 'prepend', 'append']),
          field: z.string().min(1),
          value: z.unknown(),
        }),
      ),
    }),
    redactions: z.array(zRedaction).optional(),
    policy_id: z.string().optional(),
  }),
]);

export interface OpaOptions {
  /** OPA's base URL, e.g. `http://localhost:8181`. */
  url: string;
  /** Per decision; past it the evaluation fails (and the run is denied). */
  timeoutMs: number;
}

/**
 * Asks OPA for one decision: `POST /v1/data/aether/aps/<point>/decision`
 * with the APS context as `input` (docs/policies.md). No `result` (the
 * package isn't loaded), OPA not answering or answering anything but a
 * decision throws `PolicyEvaluationError`, which the engine turns into a
 * denial (`on_error: deny`).
 */
export class OpaDecisions {
  constructor(private readonly options: OpaOptions) {}

  /** The policy ID audit records and denials name for a point. */
  static policyId(point: InterceptionPoint): string {
    return `opa:aether.aps.${point}`;
  }

  async decide(
    point: InterceptionPoint,
    context: unknown,
  ): Promise<PolicyDecision> {
    const policyId = OpaDecisions.policyId(point);
    const fail = (cause: unknown) =>
      new PolicyEvaluationError({
        policy_id: policyId,
        interception_point: point,
        cause,
      });
    const url = new URL(
      `/v1/data/aether/aps/${point}/decision`,
      this.options.url,
    );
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
      throw fail(error);
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw fail(
        new Error(
          `OPA answered HTTP ${response.status}: ${text.slice(0, 500)}`,
        ),
      );
    }
    let body: { result?: unknown };
    try {
      body = (await response.json()) as { result?: unknown };
    } catch (error) {
      throw fail(error);
    }
    if (body.result === undefined) {
      throw fail(
        new Error(
          `OPA has no decision at aether.aps.${point}.decision (is the policy loaded?)`,
        ),
      );
    }
    const parsed = zDecision.safeParse(body.result);
    if (!parsed.success) {
      throw fail(
        new Error(
          `aether.aps.${point}.decision isn't an APS decision: ${parsed.error.message}`,
        ),
      );
    }
    return parsed.data as PolicyDecision;
  }

  /** The engine's policies, one per interception point. */
  policies(): {
    input: InputPolicy[];
    tool_call: ToolCallPolicy[];
    output: OutputPolicy[];
  } {
    return {
      input: [
        {
          id: OpaDecisions.policyId('input'),
          evaluate: (context) => this.decide('input', context),
        },
      ],
      tool_call: [
        {
          id: OpaDecisions.policyId('tool_call'),
          evaluate: (context) => this.decide('tool_call', context),
        },
      ],
      output: [
        {
          id: OpaDecisions.policyId('output'),
          evaluate: (context) => this.decide('output', context),
        },
      ],
    };
  }
}
