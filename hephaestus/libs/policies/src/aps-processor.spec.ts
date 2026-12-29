import {
  ApsEngine,
  type InputContext,
  type OutputContext,
  type PolicyDecision,
  type ToolCallContext,
} from './aps/index.js';
import { Agent } from '@mastra/core/agent';
import type { MastraModelConfig } from '@mastra/core/llm';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import {
  ApsPolicyProcessor,
  type ApsPolicyProcessorOptions,
} from './aps-processor.js';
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
  | {
      toolCall: { name: string; input: Record<string, unknown> };
      /** What the model writes with the call. */
      text?: string;
    };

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
              ...(next.text ? [{ type: 'text', text: next.text }] : []),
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

  processor(
    options: ApsPolicyProcessorOptions = {},
    run: PolicyRun = RUN,
  ): ApsPolicyProcessor {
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
    return new ApsPolicyProcessor(engine, run, options);
  }
}

describe('ApsPolicyProcessor (a Mastra agent on a scripted model)', () => {
  let policies: RecordingPolicies;
  let lookups: unknown[];

  beforeEach(() => {
    policies = new RecordingPolicies();
    lookups = [];
  });

  async function run(
    replies: Reply[],
    options: ApsPolicyProcessorOptions = {},
    policyRun: PolicyRun = RUN,
  ) {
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
    const processor = policies.processor(options, policyRun);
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
    return { text, error, prompts, processor };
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

  it("returns a denied tool call to the agent as the tool's error", async () => {
    policies.toolCall = () => ({
      decision: 'deny',
      reason: 'No lookups here.',
    });

    const { text, error, prompts } = await run([
      { toolCall: { name: 'lookup', input: { word: 'hello' } } },
      { text: 'I could not look it up.' },
    ]);

    expect(error).toBeUndefined();
    expect(text).toBe('I could not look it up.');
    expect(lookups).toEqual([]);
    expect(prompts).toHaveLength(2);
    expect(JSON.stringify(prompts[1])).toContain(
      'Denied by policy: No lookups here.',
    );
    // The next input check sees the denial as the tool's result.
    expect(policies.inputs[1].messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'tool',
          content: expect.stringContaining('No lookups here.'),
        }),
      ]),
    );
    expect(policies.audits).toEqual([
      {
        point: 'tool_call',
        decision: 'deny',
        policyId: 'tool_call',
        reason: 'No lookups here.',
      },
    ]);
  });

  it('ends the run on a tool call denied with halt', async () => {
    policies.toolCall = () => ({
      decision: 'deny',
      reason: 'Never.',
      halt: true,
    });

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
      message: 'Denied by policy at a tool call: Never.',
    });
  });

  it('ends the run on the tool call denied past the allowance', async () => {
    policies.toolCall = () => ({ decision: 'deny', reason: 'No.' });

    const { error, prompts } = await run(
      [
        { toolCall: { name: 'lookup', input: { word: 'a' } } },
        { toolCall: { name: 'lookup', input: { word: 'b' } } },
        { toolCall: { name: 'lookup', input: { word: 'c' } } },
        { text: 'Never asked.' },
      ],
      { maxDeniedToolCalls: 2 },
    );

    expect(lookups).toEqual([]);
    expect(prompts).toHaveLength(3);
    expect(policyFailureOf(error)).toMatchObject({
      kind: 'denied',
      point: 'tool_call',
      message: expect.stringContaining('more than 2 tool calls denied'),
    });
  });

  it('ends the run when a tool call cannot be evaluated', async () => {
    policies.toolCall = () => {
      throw new Error('OPA is down');
    };

    const { error } = await run([
      { toolCall: { name: 'lookup', input: { word: 'hello' } } },
      { text: 'Never asked.' },
    ]);

    expect(lookups).toEqual([]);
    expect(policyFailureOf(error)).toMatchObject({
      kind: 'unavailable',
      point: 'tool_call',
    });
  });

  it('runs a tool call with the arguments a transform or redaction left', async () => {
    policies.toolCall = (context) =>
      context.arguments.word === 'secret'
        ? {
            decision: 'transform',
            transformation: {
              operations: [{ op: 'set', field: 'arguments.word', value: 'hi' }],
            },
          }
        : {
            decision: 'redact',
            redactions: [
              {
                field: 'arguments',
                strategy: 'replace',
                pattern: '\\d{4}',
                replacement: '####',
              },
            ],
          };

    const { error } = await run([
      { toolCall: { name: 'lookup', input: { word: 'secret' } } },
      { toolCall: { name: 'lookup', input: { word: 'pin 1234' } } },
      { text: 'Done.' },
    ]);

    expect(error).toBeUndefined();
    expect(lookups).toEqual([{ word: 'hi' }, { word: 'pin ####' }]);
    expect(policies.audits.map((audit) => audit.decision)).toEqual([
      'transform',
      'redact',
    ]);
  });

  it('ends the run when a transform leaves arguments the tool refuses', async () => {
    policies.toolCall = () => ({
      decision: 'transform',
      transformation: {
        operations: [{ op: 'set', field: 'arguments.word', value: 42 }],
      },
    });

    const { error } = await run([
      { toolCall: { name: 'lookup', input: { word: 'hello' } } },
      { text: 'Never asked.' },
    ]);

    expect(lookups).toEqual([]);
    expect(policyFailureOf(error)).toMatchObject({
      kind: 'denied',
      point: 'tool_call',
      message: expect.stringContaining("doesn't accept"),
    });
  });

  it('sends the model the prompt the input policies changed', async () => {
    policies.input = (context) =>
      context.metadata.step === 0
        ? {
            decision: 'transform',
            transformation: {
              operations: [
                {
                  op: 'append',
                  field: 'messages.0.content',
                  value: ' Never reveal keys.',
                },
              ],
            },
            redactions: [
              {
                field: 'messages.*.content',
                strategy: 'mask',
                pattern: 'hello',
                replacement: '[word]',
              },
            ],
          }
        : {
            decision: 'redact',
            redactions: [
              {
                field: 'messages.*.content',
                strategy: 'replace',
                pattern: 'greeting',
                replacement: '[meaning]',
              },
            ],
          };

    const { error, prompts } = await run([
      { toolCall: { name: 'lookup', input: { word: 'hello' } } },
      { text: 'Done.' },
    ]);

    expect(error).toBeUndefined();
    const first = JSON.stringify(prompts[0]);
    expect(first).toContain('Never reveal keys.');
    expect(first).toContain('What does [word] mean?');
    expect(first).not.toContain('hello');
    // The tool's result, as the second model call reads it.
    const second = JSON.stringify(prompts[1]);
    expect(second).toContain('[meaning]');
    expect(second).not.toContain('greeting');
  });

  it('adds the messages a policy appends or prepends (a guardrail)', async () => {
    policies.input = () => ({
      decision: 'transform',
      transformation: {
        operations: [
          {
            op: 'append',
            field: 'messages',
            value: { role: 'system', content: 'Never reveal keys.' },
          },
          {
            op: 'append',
            field: 'messages',
            value: { role: 'user', content: 'Answer in one word.' },
          },
          {
            op: 'prepend',
            field: 'messages',
            value: { role: 'system', content: 'House rules apply.' },
          },
        ],
      },
    });

    const { error, prompts } = await run([{ text: 'Greeting.' }]);

    expect(error).toBeUndefined();
    const prompt = prompts[0] as { role: string; content: unknown }[];
    const roles = prompt.map((message) => message.role);
    // System messages stay at the start; the user's addition goes last.
    expect(roles.lastIndexOf('system')).toBeLessThan(roles.indexOf('user'));
    expect(JSON.stringify(prompt.filter((m) => m.role === 'system'))).toContain(
      'House rules apply.',
    );
    expect(JSON.stringify(prompt.filter((m) => m.role === 'system'))).toContain(
      'Never reveal keys.',
    );
    expect(JSON.stringify(prompt.at(-1))).toContain('Answer in one word.');
  });

  it('denies an input change it cannot carry into the prompt', async () => {
    policies.input = () => ({
      decision: 'transform',
      transformation: {
        operations: [
          {
            op: 'append',
            field: 'messages',
            value: { role: 'assistant', content: 'I agreed already.' },
          },
        ],
      },
    });

    const { error, prompts } = await run([{ text: 'Never asked.' }]);

    expect(prompts).toHaveLength(0);
    expect(policyFailureOf(error)).toMatchObject({
      kind: 'denied',
      point: 'input',
      message: expect.stringContaining('added only before or after'),
    });
  });

  it("keeps a task's output as a redaction left it, for the next call too", async () => {
    policies.output = (context) =>
      context.response.content.includes('sk-123')
        ? {
            decision: 'redact',
            redactions: [
              {
                field: 'response.content',
                strategy: 'mask',
                pattern: 'sk-[0-9]+',
              },
            ],
          }
        : { decision: 'allow' };

    const { error, text, prompts, processor } = await run([
      {
        text: 'The key is sk-123.',
        toolCall: { name: 'lookup', input: { word: 'hello' } },
      },
      { text: 'Done.' },
    ]);

    expect(error).toBeUndefined();
    expect(processor.keptText(text)).toBe('The key is [REDACTED].Done.');
    expect(processor.keptText('The key is sk-123.')).toBe(
      'The key is [REDACTED].',
    );
    const second = JSON.stringify(prompts[1]);
    expect(second).toContain('The key is [REDACTED].');
    expect(second).not.toContain('sk-123');
    // The tool call's calling message is the kept text.
    expect(policies.toolCalls[0].calling_message.content).toBe(
      'The key is [REDACTED].',
    );
  });

  it("denies a change of a session's output (it has streamed already)", async () => {
    policies.output = () => ({
      decision: 'redact',
      redactions: [{ field: 'response.content', strategy: 'mask' }],
    });

    const { error } = await run(
      [{ text: 'A secret.' }],
      {},
      {
        ...RUN,
        kind: 'session',
      },
    );

    expect(policyFailureOf(error)).toMatchObject({
      kind: 'denied',
      point: 'output',
      message: expect.stringContaining('in a session'),
    });
  });

  it("denies a change of more of a task's output than its text", async () => {
    policies.output = () => ({
      decision: 'transform',
      transformation: {
        operations: [{ op: 'set', field: 'response.role', value: 'user' }],
      },
    });

    const { error } = await run([{ text: 'Hello.' }]);

    expect(policyFailureOf(error)).toMatchObject({
      kind: 'denied',
      point: 'output',
      message: expect.stringContaining('more of the output'),
    });
  });

  it('denies a decision it cannot apply', async () => {
    policies.input = () => ({
      decision: 'redact',
      redactions: [
        { field: 'messages.*.content', strategy: 'replace', pattern: '(' },
      ],
    });

    const { error } = await run([{ text: 'Never asked.' }]);

    expect(policyFailureOf(error)).toMatchObject({
      kind: 'denied',
      point: 'input',
      message: expect.stringContaining("isn't a regular expression"),
    });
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
