import type {
  ApsEngine,
  InputContext,
  Message,
  Metadata,
  ToolCallContext,
} from '@agentpolicyspecification/core';
import type {
  ProcessLLMRequestArgs,
  ProcessOutputStepArgs,
  Processor,
} from '@mastra/core/processors';

import type { PolicyRun } from './policy-checks.js';

/**
 * Enforces APS for one agent run (a task's execution or a session's turn),
 * as a Mastra processor, at the three interception points:
 *
 * - **input**, before every model call (`processLLMRequest`): the prompt as
 *   it goes to the model (instructions, the conversation, tool results);
 * - **output**, after every model call (`processOutputStep`), before any of
 *   its tool calls run: the text the model wrote, when it wrote any;
 * - **tool_call**, each tool call of that model call, before it runs.
 *
 * A denial throws the engine's `PolicyDenialError`, a failed evaluation its
 * `PolicyEvaluationError` (on_error: deny), and the run ends with it: nothing
 * the model asked for runs and nothing it wrote is kept. Use the same
 * instance in `inputProcessors` and `outputProcessors`, for one run only.
 *
 * Unlike `@agentpolicyspecification/mastra`'s `withAps` (the first input and
 * the final text) and `withApsTools` (tools passed in, which leaves out
 * Mastra's own workspace and skill tools), this sees every step and every
 * tool.
 */
export class ApsPolicyProcessor implements Processor<'aps-policy'> {
  readonly id = 'aps-policy' as const;
  readonly name = 'Agent Policy Specification';

  constructor(
    private readonly engine: ApsEngine,
    private readonly run: PolicyRun,
  ) {}

  async processLLMRequest({
    prompt,
    stepNumber,
  }: ProcessLLMRequestArgs): Promise<undefined> {
    const context: InputContext = {
      messages: apsMessages(prompt),
      metadata: this.metadata(stepNumber),
    };
    await this.engine.evaluateInput(context);
    return undefined;
  }

  async processOutputStep({
    text,
    toolCalls,
    stepNumber,
    messageList,
  }: ProcessOutputStepArgs): Promise<ProcessOutputStepArgs['messageList']> {
    const metadata = this.metadata(stepNumber);
    const content = text ?? '';
    if (content) {
      await this.engine.evaluateOutput({
        response: { role: 'assistant', content },
        metadata,
      });
    }
    for (const call of toolCalls ?? []) {
      const context: ToolCallContext = {
        tool_name: call.toolName,
        arguments: argumentsOf(call.args),
        calling_message: { role: 'assistant', content },
        metadata: { ...metadata, tool_call_id: call.toolCallId },
      };
      await this.engine.evaluateToolCall(context);
    }
    return messageList;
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
    };
  }
}

type PromptMessage = ProcessLLMRequestArgs['prompt'][number];

/**
 * The prompt as APS messages. APS knows `system`, `user` and `assistant`
 * with text content; besides those (docs/policies.md, Input):
 *
 * - a tool's result is a `user` message (it's input the model reads, from
 *   outside) with `source: "tool"`, `tool_name` and the result as content;
 * - an assistant message's tool calls are in `tool_calls` (name, arguments).
 *
 * Files and images are named, never inlined.
 */
export function apsMessages(prompt: readonly PromptMessage[]): Message[] {
  return prompt.flatMap((message): Message[] => {
    switch (message.role) {
      case 'system':
        return [{ role: 'system', content: message.content }];
      case 'user':
        return [{ role: 'user', content: textOf(message.content) }];
      case 'assistant': {
        const calls = message.content.flatMap((part) =>
          part.type === 'tool-call'
            ? [{ tool_name: part.toolName, arguments: argumentsOf(part.input) }]
            : [],
        );
        const results = message.content.flatMap((part) =>
          part.type === 'tool-result' ? [toolResult(part)] : [],
        );
        return [
          {
            role: 'assistant',
            content: textOf(message.content),
            ...(calls.length > 0 ? { tool_calls: calls } : {}),
          } as Message,
          ...results,
        ];
      }
      case 'tool':
        return message.content.map((part) => toolResult(part));
      default:
        return [];
    }
  });
}

function toolResult(part: {
  toolName: string;
  toolCallId: string;
  output: unknown;
}): Message {
  return {
    role: 'user',
    content: outputText(part.output),
    source: 'tool',
    tool_name: part.toolName,
    tool_call_id: part.toolCallId,
  } as Message;
}

/** The text parts, files named. */
function textOf(content: readonly { type: string }[]): string {
  return content
    .flatMap((part) => {
      const { type, text, filename, mediaType } = part as {
        type: string;
        text?: unknown;
        filename?: unknown;
        mediaType?: unknown;
      };
      if (type === 'text' && typeof text === 'string') return [text];
      if (type === 'file') {
        return [
          `[file ${typeof filename === 'string' ? filename : ''} ${typeof mediaType === 'string' ? mediaType : ''}]`.replace(
            /\s+\]/,
            ']',
          ),
        ];
      }
      return [];
    })
    .join('\n');
}

/** A tool result's output (`{ type, value }` in AI SDK v5) as text. */
function outputText(output: unknown): string {
  const { type, value } = (output ?? {}) as { type?: unknown; value?: unknown };
  if (type === 'text' || type === 'error-text') {
    return typeof value === 'string' ? value : JSON.stringify(value);
  }
  if (type === 'content' && Array.isArray(value)) {
    return textOf(value as { type: string }[]);
  }
  if (type !== undefined && value !== undefined) {
    return JSON.stringify(value);
  }
  return typeof output === 'string' ? output : JSON.stringify(output ?? null);
}

/** Tool arguments are an object in APS; anything else is wrapped. */
function argumentsOf(args: unknown): Record<string, unknown> {
  if (typeof args === 'string') {
    try {
      return argumentsOf(JSON.parse(args) as unknown);
    } catch {
      return { value: args };
    }
  }
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    return args as Record<string, unknown>;
  }
  return args === undefined ? {} : { value: args };
}
