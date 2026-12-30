import { describe, expect, it, vi } from 'vitest';

import type { ExecutionActivity } from './execution-activity.js';
import { ToolCallStarts } from './tool-call-starts.js';

describe('ToolCallStarts', () => {
  const activityOf = () => {
    const toolCallStarted = vi.fn();
    return {
      activity: { toolCallStarted } as unknown as ExecutionActivity,
      toolCallStarted,
    };
  };

  it('records a call before it runs, with the arguments it runs with', async () => {
    const { activity, toolCallStarted } = activityOf();
    const order: string[] = [];
    toolCallStarted.mockImplementation(() => order.push('started'));
    const tool = {
      description: 'Runs',
      execute: vi.fn((input: unknown, _options?: unknown) => {
        order.push('ran');
        return { echoed: input };
      }),
    };
    const { tools } = new ToolCallStarts(activity).processInputStep({
      tools: { run: tool },
    } as never);
    const wrapped = tools?.run as typeof tool;

    expect(wrapped.execute({ command: 'ls' }, { toolCallId: 'c1' })).toEqual({
      echoed: { command: 'ls' },
    });
    expect(order).toEqual(['started', 'ran']);
    expect(toolCallStarted).toHaveBeenCalledWith({
      toolName: 'run',
      input: { command: 'ls' },
    });
    expect(tool.execute).toHaveBeenCalledWith(
      { command: 'ls' },
      { toolCallId: 'c1' },
    );
    expect(wrapped.description).toBe('Runs');
  });

  it("leaves tools without execute (a session's frontend tools) as they are, and wraps once", () => {
    const { activity } = activityOf();
    const starts = new ToolCallStarts(activity);
    const clientTool = { description: 'Frontend' };
    const tool = { execute: () => 1 };
    const first = starts.processInputStep({
      tools: { clientTool, tool },
    } as never).tools;
    expect(first?.clientTool).toBe(clientTool);
    const again = starts.processInputStep({ tools: first } as never).tools;
    expect(again?.tool).toBe(first?.tool);
  });

  it('changes nothing for a step without tools', () => {
    const { activity } = activityOf();
    expect(new ToolCallStarts(activity).processInputStep({} as never)).toEqual(
      {},
    );
  });
});
