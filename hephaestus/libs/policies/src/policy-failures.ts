import type { InterceptionPoint } from './policy-checks.js';

/**
 * Why policy stopped a run: a denial (the policy said no: retrying won't
 * help) or an evaluation that failed (OPA unreachable, no policy, a wrong
 * answer: denied too, but worth retrying).
 */
export type PolicyFailure =
  | {
      kind: 'denied';
      point: InterceptionPoint;
      policyId: string | null;
      message: string;
    }
  | {
      kind: 'unavailable';
      point: InterceptionPoint;
      policyId: string | null;
      message: string;
    };

const POINTS: readonly string[] = ['input', 'tool_call', 'output'];

/**
 * The policy failure in an error, looking through its causes; null when it
 * isn't one. Mastra re-creates what a processor throws (its name and fields
 * kept, not its class), so APS's `PolicyDenialError` and
 * `PolicyEvaluationError` are recognised by name.
 */
export function policyFailureOf(error: unknown): PolicyFailure | null {
  for (let current = error, depth = 0; current && depth < 6; depth++) {
    const { name, message, policy_id, interception_point, cause } = current as {
      name?: unknown;
      message?: unknown;
      policy_id?: unknown;
      interception_point?: unknown;
      cause?: unknown;
    };
    if (
      (name === 'PolicyDenialError' || name === 'PolicyEvaluationError') &&
      typeof interception_point === 'string' &&
      POINTS.includes(interception_point)
    ) {
      const point = interception_point as InterceptionPoint;
      const policyId = typeof policy_id === 'string' ? policy_id : null;
      if (name === 'PolicyDenialError') {
        return {
          kind: 'denied',
          point,
          policyId,
          message: `Denied by policy at ${pointName(point)}: ${textOf(message)}`,
        };
      }
      return {
        kind: 'unavailable',
        point,
        policyId,
        message: `Policy evaluation failed at ${pointName(point)}: ${textOf(
          (cause as { message?: unknown } | undefined)?.message ?? cause,
        )}`,
      };
    }
    current = cause;
  }
  return null;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : String(value);
}

function pointName(point: InterceptionPoint): string {
  return point === 'tool_call' ? 'a tool call' : `the model's ${point}`;
}
