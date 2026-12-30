import { isDeepStrictEqual } from 'node:util';

import {
  PolicyDenialError,
  type ApsEngine,
  type InputContext,
  type Metadata,
  type ToolCallContext,
} from './aps/index.js';
import type {
  ProcessInputStepArgs,
  ProcessLLMRequestArgs,
  ProcessLLMRequestResult,
  ProcessOutputResultArgs,
  ProcessOutputStepArgs,
  Processor,
} from '@mastra/core/processors';

import type { PolicyRun } from './policy-checks.js';
import {
  apsPrompt,
  argumentsOf,
  changedPrompt,
  UnsupportedChangeError,
  type Prompt,
} from './prompt-messages.js';

/** Denied tool calls a run may have before the next one ends it. */
export const DEFAULT_MAX_DENIED_TOOL_CALLS = 5;

/** Marks a tool this processor wrapped, so a step's tools aren't wrapped twice. */
const WRAPPED = Symbol('aps-policy-wrapped');

interface RunnableTool {
  execute?: (input: unknown, context: unknown) => unknown;
  /** Mastra's converted tools: its own check of the arguments. */
  validateInput?: (value: unknown) => { error?: unknown } | undefined;
  /** An AI SDK tool's schema. */
  parameters?: {
    validate?: (
      value: unknown,
    ) => { success: boolean } | Promise<{ success: boolean }>;
  };
  [WRAPPED]?: true;
}

export interface ApsPolicyProcessorOptions {
  /**
   * Tool calls denied without `halt` go back to the agent as the tool's
   * error; past this many in a run, the next denial ends it (an agent
   * probing the policies). Default 5.
   */
  maxDeniedToolCalls?: number;
}

/**
 * Enforces APS for one agent run (a task's execution or a session's turn),
 * as a Mastra processor, at the three interception points:
 *
 * - **input**, before every model call (`processLLMRequest`): the prompt as
 *   it goes to the model (instructions, the conversation, tool results).
 *   `redact` and `transform` change the prompt the model gets (the messages'
 *   text and earlier tool calls' arguments; `changedPrompt`);
 * - **output**, after every model call (`processOutputStep`), before any of
 *   its tool calls run: the text the model wrote, when it wrote any. In a
 *   session it can't be changed (it has streamed already): `redact` and
 *   `transform` deny. In a task nothing has left yet, so a change of its
 *   `content` (only) is kept (`keptText`): what the runtime records as the
 *   step's text and the execution's summary, and, from the next model call
 *   on, the model's own earlier answer in the prompt;
 * - **tool_call**, each tool call, as it runs: every tool of the step
 *   (Mastra's workspace and skill tools too) is wrapped in `processInputStep`
 *   so the check runs first, with the arguments `redact` and `transform`
 *   leave. A denial goes back to the agent as the tool's error, which it can
 *   work around ("not this"), unless the policy says `halt` ("never") or the
 *   run had `maxDeniedToolCalls` already: then the run ends. A tool without
 *   `execute` (a session's frontend tools) is checked in `processOutputStep`,
 *   and a denial ends the run.
 *
 * Ending the run: input and output throw the engine's `PolicyDenialError`
 * (or its `PolicyEvaluationError`, on_error: deny). A tool call can't throw
 * past Mastra (a tool's error is the model's to read), so it keeps the error
 * and throws it at the next hook: before the next model call, or when the
 * run would finish (`processOutputResult`). Use the same instance in
 * `inputProcessors` and `outputProcessors`, for one run only.
 */
export class ApsPolicyProcessor implements Processor<'aps-policy'> {
  readonly id = 'aps-policy' as const;
  readonly name = 'Agent Policy Specification';

  private readonly maxDeniedToolCalls: number;
  /** Why the run ends: thrown at the next hook. */
  private stopped: Error | null = null;
  private deniedToolCalls = 0;
  /** The model call whose tool calls run now. */
  private step = 0;
  /** The step's tools whose calls the wrappers check. */
  private readonly runnable = new Set<string>();
  /** What the model wrote with each tool call (APS's `calling_message`). */
  private readonly callingText = new Map<string, string>();
  /** A task's outputs the policies changed: what the model wrote → kept. */
  private readonly changedOutputs = new Map<string, string>();

  constructor(
    private readonly engine: ApsEngine,
    private readonly run: PolicyRun,
    options: ApsPolicyProcessorOptions = {},
  ) {
    this.maxDeniedToolCalls =
      options.maxDeniedToolCalls ?? DEFAULT_MAX_DENIED_TOOL_CALLS;
  }

  /** Why policy ended the run, if it did; null otherwise. */
  get failure(): Error | null {
    return this.stopped;
  }

  processInputStep({ tools }: ProcessInputStepArgs): {
    tools?: Record<string, unknown>;
  } {
    this.throwIfStopped();
    if (!tools) return {};
    this.runnable.clear();
    return {
      tools: Object.fromEntries(
        Object.entries(tools).map(([name, tool]) => [
          name,
          this.wrap(name, tool as RunnableTool),
        ]),
      ),
    };
  }

  /**
   * The text to keep for what the model wrote, as the policies changed it
   * at the output point (a task's): each changed output in it replaced, so
   * a run's text (every step's, joined) is kept as well as one step's.
   */
  keptText(text: string): string;
  keptText(text: string | undefined): string | undefined;
  keptText(text: string | undefined): string | undefined {
    if (text === undefined || this.changedOutputs.size === 0) return text;
    let kept = text;
    for (const [original, changed] of this.changedOutputs) {
      if (original) kept = kept.split(original).join(changed);
    }
    return kept;
  }

  async processLLMRequest({
    prompt: given,
    stepNumber,
  }: ProcessLLMRequestArgs): Promise<ProcessLLMRequestResult> {
    this.throwIfStopped();
    // The model's earlier answers as the policies left them.
    const prompt = this.withKeptOutputs(given);
    const aps = apsPrompt(prompt);
    const metadata = this.metadata(stepNumber);
    const context: InputContext = { messages: aps.messages, metadata };
    const checked = await this.engine.evaluateInput(context);
    if (checked === context) {
      return prompt === given ? undefined : { prompt };
    }
    try {
      return {
        prompt: changedPrompt(prompt, aps, checked, { metadata }),
      };
    } catch (error) {
      if (!(error instanceof UnsupportedChangeError)) throw error;
      throw new PolicyDenialError({
        interception_point: 'input',
        reason: `The policies changed the input in a way Hephaestus can't apply: ${error.message}.`,
        halt: true,
      });
    }
  }

  async processOutputStep({
    text,
    toolCalls,
    stepNumber,
    messageList,
  }: ProcessOutputStepArgs): Promise<ProcessOutputStepArgs['messageList']> {
    this.throwIfStopped();
    this.step = stepNumber;
    const metadata = this.metadata(stepNumber);
    const content = text ?? '';
    if (content) {
      const context = {
        response: { role: 'assistant' as const, content },
        metadata,
      };
      const checked = await this.engine.evaluateOutput(context);
      if (checked !== context && !isDeepStrictEqual(checked, context)) {
        this.keepChangedOutput(context, checked);
      }
    }
    const kept = this.keptText(content);
    for (const call of toolCalls ?? []) {
      this.callingText.set(call.toolCallId, kept);
      // A tool without `execute` (a session's frontend tools) or one the
      // step doesn't have: no wrapper sees the call, so it's checked here,
      // and a denial ends the run.
      if (!this.runnable.has(call.toolName)) {
        await this.engine.evaluateToolCall(
          this.toolCallContext({
            toolName: call.toolName,
            toolCallId: call.toolCallId,
            args: call.args,
          }),
        );
      }
    }
    return messageList;
  }

  /** Ends the run here if a tool call stopped it in the last step. */
  processOutputResult({
    messages,
  }: ProcessOutputResultArgs): ProcessOutputResultArgs['messages'] {
    this.throwIfStopped();
    return messages;
  }

  /**
   * A changed output: a task's content is kept as the policies left it;
   * anything else changed, or any change in a session, denies.
   */
  private keepChangedOutput(
    context: { response: { role: 'assistant'; content: string } },
    checked: unknown,
  ): void {
    const { response, ...rest } = (checked ?? {}) as {
      response?: { role?: unknown; content?: unknown };
      [key: string]: unknown;
    };
    const { response: _original, ...originalRest } = context as {
      response: unknown;
      [key: string]: unknown;
    };
    if (this.run.kind !== 'task') {
      throw new PolicyDenialError({
        interception_point: 'output',
        reason:
          "The policies would change the model's output, which Hephaestus can't do in a session (it has been streamed already).",
        halt: true,
      });
    }
    if (
      !isDeepStrictEqual(rest, originalRest) ||
      response?.role !== 'assistant' ||
      typeof response.content !== 'string' ||
      Object.keys(response).length !== 2
    ) {
      throw new PolicyDenialError({
        interception_point: 'output',
        reason:
          "The policies changed more of the output than its text, which Hephaestus can't apply.",
        halt: true,
      });
    }
    this.changedOutputs.set(context.response.content, response.content);
  }

  /** The prompt with the model's earlier answers' text as it was kept. */
  private withKeptOutputs(prompt: Prompt): Prompt {
    if (this.changedOutputs.size === 0) return prompt;
    let changed = false;
    const next = prompt.map((message) => {
      if (message.role !== 'assistant') return message;
      let touched = false;
      const content = message.content.map((part) => {
        if (part.type !== 'text') return part;
        const kept = this.changedOutputs.get(part.text);
        if (kept === undefined) return part;
        touched = true;
        return { ...part, text: kept };
      });
      if (!touched) return message;
      changed = true;
      return { ...message, content };
    });
    return changed ? next : prompt;
  }

  private wrap(name: string, tool: RunnableTool): unknown {
    if (!tool || typeof tool !== 'object') return tool;
    if (tool[WRAPPED]) {
      this.runnable.add(name);
      return tool;
    }
    const execute = tool.execute;
    if (typeof execute !== 'function') return tool;
    this.runnable.add(name);
    const wrapped = Object.create(
      Object.getPrototypeOf(tool) as object,
    ) as RunnableTool;
    Object.assign(wrapped, tool, {
      [WRAPPED]: true,
      execute: async (input: unknown, options: unknown) => {
        const toolCallId = (options as { toolCallId?: unknown } | undefined)
          ?.toolCallId;
        const args = await this.checkToolCall({
          toolName: name,
          toolCallId: typeof toolCallId === 'string' ? toolCallId : '',
          args: input,
          tool,
        });
        return execute.call(tool, args, options);
      },
    });
    return wrapped;
  }

  /**
   * The arguments a tool call runs with, after the policies; a denial
   * thrown as the tool's error (the agent reads it), or kept to end the run.
   */
  private async checkToolCall(call: {
    toolName: string;
    toolCallId: string;
    args: unknown;
    tool: RunnableTool;
  }): Promise<unknown> {
    if (this.stopped) {
      throw new Error('Not run: a policy ended the run.');
    }
    const context = this.toolCallContext(call);
    let checked: ToolCallContext;
    try {
      checked = await this.engine.evaluateToolCall(context);
    } catch (error) {
      throw this.refused(error);
    }
    if (checked === context) return call.args;

    const { arguments: changed, ...rest } = checked;
    const { arguments: _original, ...originalRest } = context;
    if (!isDeepStrictEqual(rest, originalRest)) {
      throw this.refused(
        new PolicyDenialError({
          interception_point: 'tool_call',
          reason:
            "The policies changed more of a tool call than its arguments, which Hephaestus can't apply.",
          halt: true,
        }),
      );
    }
    const isObject =
      call.args !== null &&
      typeof call.args === 'object' &&
      !Array.isArray(call.args);
    const args = isObject ? changed : (changed as { value?: unknown }).value;
    if (!(await accepts(call.tool, args))) {
      throw this.refused(
        new PolicyDenialError({
          interception_point: 'tool_call',
          reason: `The policies changed the arguments of ${call.toolName} into ones it doesn't accept.`,
          halt: true,
        }),
      );
    }
    return args;
  }

  /**
   * The tool's error for a refused call. A denial without `halt`, within the
   * run's allowance, only refuses this call; anything else (`halt`, past the
   * allowance, an evaluation that failed) also ends the run.
   */
  private refused(error: unknown): Error {
    if (error instanceof PolicyDenialError && !error.halt) {
      this.deniedToolCalls += 1;
      if (this.deniedToolCalls <= this.maxDeniedToolCalls) {
        return new Error(
          `Denied by policy: ${error.message} The call wasn't run; don't repeat it. Do the work another way, or say why it can't be done.`,
        );
      }
      this.stopped = new PolicyDenialError({
        policy_id: error.policy_id,
        interception_point: 'tool_call',
        reason: `${error.message} (more than ${this.maxDeniedToolCalls} tool calls denied in this run)`,
        halt: true,
      });
    } else {
      this.stopped = error instanceof Error ? error : new Error(String(error));
    }
    return new Error('Not run: a policy ended the run.');
  }

  private toolCallContext(call: {
    toolName: string;
    toolCallId: string;
    args: unknown;
  }): ToolCallContext {
    return {
      tool_name: call.toolName,
      arguments: argumentsOf(call.args),
      calling_message: {
        role: 'assistant',
        content: this.callingText.get(call.toolCallId) ?? '',
      },
      metadata: { ...this.metadata(this.step), tool_call_id: call.toolCallId },
    };
  }

  private throwIfStopped(): void {
    if (this.stopped) throw this.stopped;
  }

  /** APS's metadata, plus the run's IDs (docs/policies.md, Metadata). */
  private metadata(step: number): Metadata {
    const run = this.run;
    return {
      agent_id: run.agentId,
      session_id: run.sessionId,
      timestamp: new Date().toISOString(),
      run_kind: run.kind,
      organization_id: run.organizationId,
      project_id: run.projectId,
      agent_version_id: run.agentVersionId,
      policy_set_version_id: run.policySetVersionId,
      step,
      ...(run.taskId ? { task_id: run.taskId } : {}),
      ...(run.topLevelTaskId ? { top_level_task_id: run.topLevelTaskId } : {}),
      ...(run.executionId ? { execution_id: run.executionId } : {}),
      ...(run.speaker ? { speaker: run.speaker } : {}),
      runtime_engine: run.engine ?? 'mastra',
    };
  }

  /**
   * A run that isn't Mastra's (a Claude Code routine, ../docs/routines.md):
   * the text sent to it, checked at the **input** point as one `user`
   * message. Returns the text to send, as `redact` and `transform` left it;
   * any other change can't be carried over and denies.
   */
  async checkSent(text: string): Promise<string> {
    const metadata = this.metadata(0);
    const context: InputContext = {
      messages: [{ role: 'user', content: text }],
      metadata,
    };
    const checked = await this.engine.evaluateInput(context);
    if (checked === context) return text;
    const [message, ...rest] = checked.messages;
    if (
      rest.length > 0 ||
      message?.role !== 'user' ||
      typeof message.content !== 'string' ||
      !isDeepStrictEqual(checked.metadata, metadata)
    ) {
      throw new PolicyDenialError({
        interception_point: 'input',
        reason:
          "The policies would change the routine's payload in a way Hephaestus can't carry over (only its text can change).",
        halt: true,
      });
    }
    return message.content;
  }

  /**
   * What a run that isn't Mastra's reported (its summary, then each
   * artifact's content), each checked at the **output** point. It came back
   * already, so it can't be changed: `redact` and `transform` deny.
   */
  async checkReceived(
    texts: { content: string; artifact?: { title: string; kind: string } }[],
  ): Promise<void> {
    for (const { content, artifact } of texts) {
      if (!content) continue;
      const context = {
        response: { role: 'assistant' as const, content },
        metadata: this.metadata(0),
        ...(artifact ? { artifact } : {}),
      };
      const checked = await this.engine.evaluateOutput(context);
      if (checked !== context && !isDeepStrictEqual(checked, context)) {
        throw new PolicyDenialError({
          interception_point: 'output',
          reason:
            "The policies would change what the routine reported, which Hephaestus can't do (it's on the branch and in its artifacts already).",
          halt: true,
        });
      }
    }
  }
}

/**
 * Whether the tool takes these arguments (after a policy changed them), by
 * its own check: Mastra's `validateInput`, or an AI SDK schema's `validate`.
 * A tool without either takes anything.
 */
async function accepts(tool: RunnableTool, args: unknown): Promise<boolean> {
  if (typeof tool.validateInput === 'function') {
    return !tool.validateInput(args)?.error;
  }
  const validate = tool.parameters?.validate;
  if (typeof validate === 'function') {
    return (await validate.call(tool.parameters, args)).success;
  }
  return true;
}
