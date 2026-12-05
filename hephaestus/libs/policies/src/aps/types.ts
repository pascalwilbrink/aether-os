/**
 * The Agent Policy Specification's types (APS 0.1,
 * https://agentpolicyspecification.github.io): what a policy sees at each
 * interception point, and what it decides. Brought in from the reference
 * SDK (`@agentpolicyspecification/core` 0.1.0, Apache-2.0) to be evolved
 * here (`../../../../docs/policies.md`).
 */

export type InterceptionPoint = 'input' | 'tool_call' | 'output';

/** A message in a conversation. */
export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
  [key: string]: unknown;
}

/** A message the model produced. */
export interface AssistantMessage extends Message {
  role: 'assistant';
}

/** Attached to every context: who and when, plus Aether-os's own IDs. */
export interface Metadata {
  agent_id: string;
  session_id: string;
  /** ISO 8601. */
  timestamp: string;
  [key: string]: unknown;
}

/** Input interception: the prompt before it goes to the model. */
export interface InputContext {
  messages: Message[];
  metadata: Metadata;
  [key: string]: unknown;
}

/** Tool call interception: a tool call before it runs. */
export interface ToolCallContext {
  tool_name: string;
  arguments: Record<string, unknown>;
  calling_message: AssistantMessage;
  metadata: Metadata;
  [key: string]: unknown;
}

/** Output interception: what the model answered. */
export interface OutputContext {
  response: AssistantMessage;
  metadata: Metadata;
  [key: string]: unknown;
}

export type Context = InputContext | ToolCallContext | OutputContext;

export interface AllowDecision {
  decision: 'allow';
  /** Also produce an audit record. */
  audit?: boolean;
}

export interface DenyDecision {
  decision: 'deny';
  /** May be left out for security-sensitive denials. */
  reason?: string;
  policy_id?: string;
  audit?: boolean;
  /**
   * Aether's extension (docs/policies.md): at `tool_call`, end the run ("never")
   * rather than return the denial to the agent as the tool's error ("not
   * this"). Input and output denials always end the run.
   */
  halt?: boolean;
}

export interface Redaction {
  /** Dot-notation path, e.g. `response.content`. */
  field: string;
  strategy: 'mask' | 'remove' | 'replace';
  /** Required for `mask` and `replace`. */
  replacement?: string;
  /** A regular expression; required for `replace`. */
  pattern?: string;
}

export interface RedactDecision {
  decision: 'redact';
  redactions: [Redaction, ...Redaction[]];
  policy_id?: string;
  audit?: boolean;
}

export interface Transformation {
  operations: {
    op: 'set' | 'prepend' | 'append';
    /** Dot-notation path. */
    field: string;
    value: unknown;
  }[];
}

export interface TransformDecision {
  decision: 'transform';
  transformation: Transformation;
  policy_id?: string;
  /**
   * Aether's extension: redactions applied after the operations (Themis's
   * dispatcher merges the sets' redactions and transformations into one).
   */
  redactions?: Redaction[];
  audit?: boolean;
}

/** Only an audit record; the interaction goes on unchanged. */
export interface AuditDecision {
  decision: 'audit';
  reason?: string;
}

export type PolicyDecision =
  | AllowDecision
  | DenyDecision
  | RedactDecision
  | TransformDecision
  | AuditDecision;

interface Policy<C> {
  readonly id: string;
  evaluate(context: C): Promise<PolicyDecision> | PolicyDecision;
}

export type InputPolicy = Policy<InputContext>;
export type ToolCallPolicy = Policy<ToolCallContext>;
export type OutputPolicy = Policy<OutputContext>;
