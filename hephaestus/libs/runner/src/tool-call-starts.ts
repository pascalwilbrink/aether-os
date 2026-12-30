import type { ProcessInputStepArgs, Processor } from '@mastra/core/processors';

import type { ExecutionActivity } from './execution-activity.js';

const WRAPPED = Symbol('tool-call-starts-wrapped');

interface RunnableTool {
  execute?: (input: unknown, context: unknown) => unknown;
  [WRAPPED]?: true;
}

/**
 * Records each tool call in the execution's activity log as it starts
 * (`tool_call_started`, docs/tasks.md Activity), so a long call shows
 * before it's done; the step's `tool_call` says how it ended. A Mastra
 * processor wrapping every tool of each step (the workspace's and skills'
 * too). Put it before the policy processor in `inputProcessors`: the
 * policy's wrapper is then the outer one, so a start is recorded only for a
 * call the policies let run, with the arguments they left.
 */
export class ToolCallStarts implements Processor<'tool-call-starts'> {
  readonly id = 'tool-call-starts' as const;
  readonly name = 'Tool call starts';

  constructor(private readonly activity: ExecutionActivity) {}

  processInputStep({ tools }: ProcessInputStepArgs): {
    tools?: Record<string, unknown>;
  } {
    if (!tools) return {};
    return {
      tools: Object.fromEntries(
        Object.entries(tools).map(([name, tool]) => [
          name,
          this.wrap(name, tool as RunnableTool),
        ]),
      ),
    };
  }

  private wrap(name: string, tool: RunnableTool): unknown {
    if (!tool || typeof tool !== 'object' || tool[WRAPPED]) return tool;
    const execute = tool.execute;
    if (typeof execute !== 'function') return tool;
    const wrapped = Object.create(
      Object.getPrototypeOf(tool) as object,
    ) as RunnableTool;
    Object.assign(wrapped, tool, {
      [WRAPPED]: true,
      execute: (input: unknown, options: unknown) => {
        this.activity.toolCallStarted({ toolName: name, input });
        return execute.call(tool, input, options);
      },
    });
    return wrapped;
  }
}
