import {
  ApsEngine,
  type InputContext,
  type OutputContext,
  type PolicyDecision,
  type ToolCallContext,
} from '@agentpolicyspecification/core';
import { Agent } from '@mastra/core/agent';
import type { MastraModelConfig } from '@mastra/core/llm';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import { ApsPolicyProcessor } from './aps-processor.js';
import type { PolicyDecisionRecord, PolicyRun } from './policy-checks.js';
import { policyFailureOf } from './policy-failures.js';

const RUN: PolicyRun = {
  kind: 'task',
  organizationId: 'org-1',
  projectId: 'project-1',
  agentId: 'agent-1',
  agentVersionId: 'version-1',
  policySetVersionId: null,
  sessionId: 'execution-1',
  taskId: 'task-1',
  topLevelTaskId: 'task-1',
  executionId: 'execution-1',
};

type Reply =
  | { text: string }
  | { toolCall: { name: string; input: Record<string, unknown> } };

/** An AI SDK v2 model answering from a script, recording its prompts. */
function scriptedModel(replies: Reply[]): {
  model: MastraModelConfig;
  prompts: unknown[];
} {
  const prompts: unknown[] = [];
  const reply = (options: { prompt: unknown }) => {
    prompts.push(options.prompt);
    const next = replies.shift() ?? { text: 'Done.' };
    const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };
    return Promise.resolve(
      'toolCall' in next
        ? {
            content: [
              {
                type: 'tool-call',
                toolCallId: `call-${prompts.length}`,
                toolName: next.toolCall.name,
                input: JSON.stringify(next.toolCall.input),
              },
            ],
            finishReason: 'tool-calls',
            usage,
            warnings: [],
          }
        : {
            content: [{ type: 'text', text: next.text }],
            finishReason: 'stop',
            usage,
            warnings: [],
          },
    );
  };
  const model = {
    specificationVersion: 'v2',
    provider: 'scripted',
    modelId: 'scripted',
    supportedUrls: {},
    doGenerate: reply,
    doStream: () => Promise.reject(new Error('not scripted')),
  };
  return { model: model as unknown as MastraModelConfig, prompts };
}

/** What each interception point was asked, and the policies' answers. */
class RecordingPolicies {
  readonly inputs: InputContext[] = [];
  readonly toolCalls: ToolCallContext[] = [];
  readonly outputs: OutputContext[] = [];
  readonly audits: PolicyDecisionRecord[] = [];
  input: (context: InputContext) => PolicyDecision = () => ({
    decision: 'allow',
  });
  toolCall: (context: ToolCallContext) => PolicyDecision = () => ({
    decision: 'allow',
  });
  output: (context: OutputContext) => PolicyDecision = () => ({
    decision: 'allow',
  });

  processor(): ApsPolicyProcessor {
    const engine = new ApsEngine({
      policySet: {
        on_error: 'deny',
        input: [
          {
            id: 'input',
            evaluate: (context) => {
              this.inputs.push(structuredClone(context));
              return this.input(context);
            },
          },
        ],
        tool_call: [
          {
            id: 'tool_call',
            evaluate: (context) => {
              this.toolCalls.push(structuredClone(context));
              return this.toolCall(context);
            },
          },
        ],
        output: [
          {
            id: 'output',
            evaluate: (context) => {
              this.outputs.push(structuredClone(context));
              return this.output(context);
            },
          },
        ],
      },
      onAudit: (record) => {
        this.audits.push({
          point: record.interception_point,
          decision: record.decision,
          policyId: record.policy_id ?? null,
          reason: record.reason ?? null,
        });
      },
    });
    return new ApsPolicyProcessor(engine, RUN);
  }
}

describe('ApsPolicyProcessor (a Mastra agent on a scripted model)', () => {
  let policies: RecordingPolicies;
  let lookups: unknown[];

  beforeEach(() => {
    policies = new RecordingPolicies();
    lookups = [];
  });

  async function run(replies: Reply[]) {
    const { model, prompts } = scriptedModel(replies);
    const agent = new Agent({
      id: 'agent',
      name: 'agent',
      instructions: 'You look things up.',
      model,
      tools: {
        lookup: createTool({
          id: 'lookup',
          description: 'Looks a word up.',
          inputSchema: z.object({ word: z.string() }),
          execute: (input) => {
            lookups.push(input);
            return Promise.resolve({ meaning: 'a greeting' });
          },
        }),
      },
    });
    const processor = policies.processor();
    let error: unknown;
    let text: string | undefined;
    try {
      const result = await agent.generate('What does hello mean?', {
        maxSteps: 5,
        inputProcessors: [processor],
        outputProcessors: [processor],
      });
      text = result.text;
      error = result.error ?? (result.tripwire ? result : undefined);
    } catch (thrown) {
      error = thrown;
    }
    return { text, error, prompts };
  }

  it('checks every model call, tool call and output, with the run as metadata', async () => {
    const { text, error, prompts } = await run([
      { toolCall: { name: 'lookup', input: { word: 'hello' } } },
      { text: 'It is a greeting.' },
    ]);

    expect(error).toBeUndefined();
    expect(text).toBe('It is a greeting.');
    expect(lookups).toEqual([{ word: 'hello' }]);
    expect(prompts).toHaveLength(2);

    // Input: before each of the two model calls, the whole prompt.
    expect(policies.inputs).toHaveLength(2);
    expect(policies.inputs[0].messages).toEqual(
      expect.arrayContaining([
        { role: 'system', content: expect.stringContaining('look things up') },
        { role: 'user', content: 'What does hello mean?' },
      ]),
    );
    expect(policies.inputs[0].metadata).toMatchObject({
      agent_id: 'agent-1',
      session_id: 'execution-1',
      run_kind: 'task',
      organization_id: 'org-1',
      project_id: 'project-1',
      agent_version_id: 'version-1',
      policy_set_version_id: null,
      task_id: 'task-1',
      execution_id: 'execution-1',
      step: 0,
    });
    // The second call's prompt has the tool call and its result.
    expect(policies.inputs[1].messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'assistant',
          tool_calls: [{ tool_name: 'lookup', arguments: { word: 'hello' } }],
        }),
        expect.objectContaining({
          role: 'user',
          source: 'tool',
          tool_name: 'lookup',
          content: expect.stringContaining('a greeting'),
        }),
      ]),
    );
    expect(policies.inputs[1].metadata.step).toBe(1);

    // The tool call, before it ran.
    expect(policies.toolCalls).toEqual([
      expect.objectContaining({
        tool_name: 'lookup',
        arguments: { word: 'hello' },
        calling_message: { role: 'assistant', content: '' },
        metadata: expect.objectContaining({ tool_call_id: 'call-1' }),
      }),
    ]);

    // Output: the text the model wrote (the tool-calling step wrote none).
    expect(policies.outputs.map((output) => output.response)).toEqual([
      { role: 'assistant', content: 'It is a greeting.' },
    ]);
    expect(policies.audits).toEqual([]);
  });

  it('stops the run before a denied tool call runs', async () => {
    policies.toolCall = (context) =>
      context.tool_name === 'lookup'
        ? { decision: 'deny', reason: 'No lookups here.' }
        : { decision: 'allow' };

    const { error, prompts } = await run([
      { toolCall: { name: 'lookup', input: { word: 'hello' } } },
      { text: 'Never asked.' },
    ]);

    expect(lookups).toEqual([]);
    expect(prompts).toHaveLength(1);
    expect(policyFailureOf(error)).toEqual({
      kind: 'denied',
      point: 'tool_call',
      policyId: 'tool_call',
      message: 'Denied by policy at a tool call: No lookups here.',
    });
    expect(policies.audits).toEqual([
      {
        point: 'tool_call',
        decision: 'deny',
        policyId: 'tool_call',
        reason: 'No lookups here.',
      },
    ]);
  });

  it('never calls the model with a denied input', async () => {
    policies.input = () => ({ decision: 'deny', reason: 'Not this prompt.' });

    const { error, prompts } = await run([{ text: 'Never asked.' }]);

    expect(prompts).toHaveLength(0);
    expect(policyFailureOf(error)).toMatchObject({
      kind: 'denied',
      point: 'input',
    });
  });

  it('ends the run on a denied output', async () => {
    policies.output = () => ({ decision: 'deny', reason: 'Not this answer.' });

    const { error } = await run([{ text: 'A secret.' }]);

    expect(policyFailureOf(error)).toMatchObject({
      kind: 'denied',
      point: 'output',
      message: "Denied by policy at the model's output: Not this answer.",
    });
  });

  it('fails closed when a policy cannot be evaluated', async () => {
    policies.input = () => {
      throw new Error('OPA is down');
    };

    const { error, prompts } = await run([{ text: 'Never asked.' }]);

    expect(prompts).toHaveLength(0);
    expect(policyFailureOf(error)).toEqual({
      kind: 'unavailable',
      point: 'input',
      policyId: 'input',
      message: "Policy evaluation failed at the model's input: OPA is down",
    });
  });

  it('lets audited calls through and records them', async () => {
    policies.toolCall = () => ({ decision: 'audit', reason: 'Watch this.' });

    const { error } = await run([
      { toolCall: { name: 'lookup', input: { word: 'hi' } } },
      { text: 'Done.' },
    ]);

    expect(error).toBeUndefined();
    expect(lookups).toEqual([{ word: 'hi' }]);
    expect(policies.audits).toEqual([
      {
        point: 'tool_call',
        decision: 'audit',
        policyId: 'tool_call',
        reason: 'Watch this.',
      },
    ]);
  });
});
