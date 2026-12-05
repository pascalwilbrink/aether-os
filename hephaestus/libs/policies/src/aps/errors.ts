import type { Context, InterceptionPoint } from './types.js';

/** A policy denied the interaction. */
export class PolicyDenialError extends Error {
  readonly policy_id: string | undefined;
  readonly interception_point: InterceptionPoint;
  /** A tool call denied for good: the run ends (Aether's `halt`). */
  readonly halt: boolean;

  constructor(options: {
    policy_id?: string;
    interception_point: InterceptionPoint;
    reason?: string;
    halt?: boolean;
  }) {
    super(options.reason ?? 'Request denied by policy.');
    this.name = 'PolicyDenialError';
    this.policy_id = options.policy_id;
    this.interception_point = options.interception_point;
    this.halt = options.halt ?? false;
  }
}

/** A policy couldn't be evaluated (with `on_error: deny`, a denial). */
export class PolicyEvaluationError extends Error {
  readonly policy_id: string;
  readonly interception_point: InterceptionPoint;

  constructor(options: {
    policy_id: string;
    interception_point: InterceptionPoint;
    cause: unknown;
  }) {
    super(
      `Policy evaluation failed for '${options.policy_id}' at '${options.interception_point}'.`,
      { cause: options.cause },
    );
    this.name = 'PolicyEvaluationError';
    this.policy_id = options.policy_id;
    this.interception_point = options.interception_point;
  }
}

/** A decision worth recording: anything but a plain `allow`. */
export interface AuditRecord {
  policy_id: string | undefined;
  /** The decision, or `evaluation_error`. */
  decision: string;
  interception_point: InterceptionPoint;
  reason: string | undefined;
  context: Context;
  timestamp: string;
}
