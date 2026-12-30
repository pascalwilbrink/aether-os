import type { ProcessLLMRequestArgs } from '@mastra/core/processors';
import { isDeepStrictEqual } from 'node:util';

import type { Message } from './aps/index.js';

export type Prompt = ProcessLLMRequestArgs['prompt'];
type PromptMessage = Prompt[number];

/** Where an APS message came from in the prompt. */
type Source =
  | { kind: 'message'; index: number; markers: string[] }
  | { kind: 'tool-result'; index: number; part: number };

export interface ApsPrompt {
  messages: Message[];
  sources: Source[];
}

/**
 * The prompt as APS messages (docs/policies.md, Input), with where each came
 * from, so a policy's changes can be carried back (`changedPrompt`). APS
 * knows `system`, `user` and `assistant` with text content; besides those:
 *
 * - a tool's result is a `user` message (it's input the model reads, from
 *   outside) with `source: "tool"`, `tool_name` and the result as content;
 * - an assistant message's tool calls are in `tool_calls` (name, arguments).
 *
 * Files and images are named (`[file name type]`), never inlined.
 */
export function apsPrompt(prompt: readonly PromptMessage[]): ApsPrompt {
  const messages: Message[] = [];
  const sources: Source[] = [];
  const add = (message: Message, source: Source) => {
    messages.push(message);
    sources.push(source);
  };
  prompt.forEach((message, index) => {
    switch (message.role) {
      case 'system':
        add(
          { role: 'system', content: message.content },
          { kind: 'message', index, markers: [] },
        );
        return;
      case 'user': {
        const { text, markers } = textOf(message.content);
        add(
          { role: 'user', content: text },
          { kind: 'message', index, markers },
        );
        return;
      }
      case 'assistant': {
        const calls = message.content.flatMap((part) =>
          part.type === 'tool-call'
            ? [{ tool_name: part.toolName, arguments: argumentsOf(part.input) }]
            : [],
        );
        const { text, markers } = textOf(message.content);
        add(
          {
            role: 'assistant',
            content: text,
            ...(calls.length > 0 ? { tool_calls: calls } : {}),
          },
          { kind: 'message', index, markers },
        );
        message.content.forEach((part, at) => {
          if (part.type === 'tool-result') {
            add(toolResult(part), { kind: 'tool-result', index, part: at });
          }
        });
        return;
      }
      case 'tool':
        message.content.forEach((part, at) => {
          if (part.type === 'tool-result') {
            add(toolResult(part), { kind: 'tool-result', index, part: at });
          }
        });
        return;
      default:
        return;
    }
  });
  return { messages, sources };
}

/** The prompt as APS messages. */
export function apsMessages(prompt: readonly PromptMessage[]): Message[] {
  return apsPrompt(prompt).messages;
}

/** A change a policy asked for that can't be carried into the prompt. */
export class UnsupportedChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedChangeError';
  }
}

/**
 * The prompt with what the policies changed in its APS messages carried
 * back: a message's `content` (its text; a user or assistant message keeps
 * its files and tool calls, a tool's result becomes that text) and the
 * `arguments` of an assistant message's `tool_calls`, and messages **added**
 * before or after the others (APS's `prepend` and `append` on `messages`: a
 * guardrail), each only `role` (`system` or `user`) and text `content`
 * (`addedMessages`). An added `system` message, and a `user` one added before
 * the others, go after the prompt's own leading system messages (providers
 * take system messages only at the start); a `user` one added after, at the
 * end. Anything else (a message removed, an `assistant` message added, a
 * role, a tool's name, the metadata) can't be carried back, and throws
 * `UnsupportedChangeError`: rather than send what a policy wanted changed.
 * A file's `[file …]` name left in the text keeps the file; the name is
 * taken out of the text again.
 */
export function changedPrompt(
  prompt: Prompt,
  before: ApsPrompt,
  after: { messages: unknown; [key: string]: unknown },
  beforeRest: Record<string, unknown>,
): Prompt {
  const { messages: _after, ...afterRest } = after;
  if (!isDeepStrictEqual(beforeRest, afterRest)) {
    throw new UnsupportedChangeError(
      'only the messages of the input can be changed',
    );
  }
  if (!Array.isArray(after.messages)) {
    throw new UnsupportedChangeError('the messages are no longer a list');
  }
  const {
    kept: changed,
    before: addedBefore,
    after: addedAfter,
  } = addedMessages(before.messages, after.messages as unknown[]);
  const result = [...prompt];
  before.messages.forEach((original, at) => {
    const next = changed[at] as unknown;
    if (isDeepStrictEqual(original, next)) return;
    if (!next || typeof next !== 'object') {
      throw new UnsupportedChangeError(`message ${at} is no longer a message`);
    }
    const message = next as Record<string, unknown>;
    if (!isDeepStrictEqual(fixed(original), fixed(message))) {
      throw new UnsupportedChangeError(
        `only the content of message ${at} and its tool calls' arguments can be changed`,
      );
    }
    const content = message.content ?? '';
    if (typeof content !== 'string') {
      throw new UnsupportedChangeError(`message ${at}'s content isn't text`);
    }
    const source = before.sources[at];
    if (source.kind === 'tool-result') {
      result[source.index] = withToolResult(
        result[source.index],
        source.part,
        content,
      );
      return;
    }
    let target = result[source.index];
    if (content !== original.content) {
      target = withText(target, content, source.markers);
    }
    const calls = message.tool_calls as { arguments?: unknown }[] | undefined;
    if (
      calls &&
      !isDeepStrictEqual(calls, original.tool_calls) &&
      target.role === 'assistant'
    ) {
      let call = 0;
      target = {
        ...target,
        content: target.content.map((part) =>
          part.type === 'tool-call'
            ? { ...part, input: calls[call++]?.arguments ?? {} }
            : part,
        ),
      };
    }
    result[source.index] = target;
  });
  if (addedBefore.length === 0 && addedAfter.length === 0) return result;
  const leading = result.findIndex((message) => message.role !== 'system');
  const start = leading === -1 ? result.length : leading;
  const early = [
    ...addedBefore.filter((message) => message.role === 'system'),
    ...addedAfter.filter((message) => message.role === 'system'),
    ...addedBefore.filter((message) => message.role === 'user'),
  ].map(promptMessage);
  const late = addedAfter
    .filter((message) => message.role === 'user')
    .map(promptMessage);
  return [...result.slice(0, start), ...early, ...result.slice(start), ...late];
}

/** A message a policy added: a role and its text, nothing else. */
export interface AddedMessage {
  role: 'system' | 'user';
  content: string;
}

/**
 * The policies' messages split into the prompt's own (in order, changed or
 * not) and those added before and after them. Additions are only at the
 * start or the end (APS's `prepend` and `append`), each a `system` or `user`
 * message with text content and no other field; the first split that fits
 * is taken. Anything else throws `UnsupportedChangeError`.
 */
export function addedMessages(
  original: readonly Message[],
  changed: readonly unknown[],
): { kept: unknown[]; before: AddedMessage[]; after: AddedMessage[] } {
  const extra = changed.length - original.length;
  if (extra < 0) {
    throw new UnsupportedChangeError(
      'messages can be changed or added, not removed',
    );
  }
  if (extra === 0) return { kept: [...changed], before: [], after: [] };
  for (let first = extra; first >= 0; first -= 1) {
    const before = changed.slice(0, first);
    const kept = changed.slice(first, first + original.length);
    const after = changed.slice(first + original.length);
    if (
      [...before, ...after].every(isAddable) &&
      kept.every((message, at) => sameShape(original[at], message))
    ) {
      return {
        kept,
        before: before as AddedMessage[],
        after: after as AddedMessage[],
      };
    }
  }
  throw new UnsupportedChangeError(
    'messages can be added only before or after the others, each a system or user message with text content',
  );
}

function isAddable(message: unknown): message is AddedMessage {
  if (!message || typeof message !== 'object') return false;
  const { role, content, ...rest } = message as Record<string, unknown>;
  return (
    (role === 'system' || role === 'user') &&
    typeof content === 'string' &&
    Object.keys(rest).length === 0
  );
}

/** Whether a changed message can be the original one, changed. */
function sameShape(original: Message, message: unknown): boolean {
  if (!message || typeof message !== 'object') return false;
  return isDeepStrictEqual(
    fixed(original as unknown as Record<string, unknown>),
    fixed(message as Record<string, unknown>),
  );
}

function promptMessage(message: AddedMessage): PromptMessage {
  return message.role === 'system'
    ? { role: 'system', content: message.content }
    : { role: 'user', content: [{ type: 'text', text: message.content }] };
}

/** What may not change: everything but the content and tool calls' arguments. */
function fixed(message: Record<string, unknown>): unknown {
  const { content: _content, tool_calls, ...rest } = message;
  return {
    ...rest,
    tool_calls: Array.isArray(tool_calls)
      ? tool_calls.map((call) => {
          const { arguments: _arguments, ...name } = (call ?? {}) as Record<
            string,
            unknown
          >;
          return name;
        })
      : tool_calls,
  };
}

function withText(
  message: PromptMessage,
  content: string,
  markers: string[],
): PromptMessage {
  if (message.role === 'system') return { ...message, content };
  let text = content;
  for (const marker of markers) {
    text = text
      .replace(`${marker}\n`, '')
      .replace(`\n${marker}`, '')
      .replace(marker, '');
  }
  if (message.role !== 'user' && message.role !== 'assistant') return message;
  const parts = message.content as { type: string }[];
  const first = parts.findIndex((part) => part.type === 'text');
  const kept = parts.filter((part) => part.type !== 'text');
  const textPart = { type: 'text', text };
  const next =
    first === -1
      ? text === ''
        ? kept
        : [textPart, ...kept]
      : [
          ...parts.slice(0, first).filter((part) => part.type !== 'text'),
          textPart,
          ...parts.slice(first + 1).filter((part) => part.type !== 'text'),
        ];
  return { ...message, content: next } as PromptMessage;
}

function withToolResult(
  message: PromptMessage,
  at: number,
  content: string,
): PromptMessage {
  if (message.role !== 'tool' && message.role !== 'assistant') return message;
  const parts = [...(message.content as { type: string; output?: unknown }[])];
  const part = parts[at];
  const wasError = (part.output as { type?: unknown } | undefined)?.type;
  parts[at] = {
    ...part,
    output: {
      type:
        wasError === 'error-text' || wasError === 'error-json'
          ? 'error-text'
          : 'text',
      value: content,
    },
  };
  return { ...message, content: parts } as PromptMessage;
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
  };
}

/** The text parts, files named; the names, to take out again. */
function textOf(content: readonly { type: string }[]): {
  text: string;
  markers: string[];
} {
  const markers: string[] = [];
  const text = content
    .flatMap((part) => {
      const { type, text, filename, mediaType } = part as {
        type: string;
        text?: unknown;
        filename?: unknown;
        mediaType?: unknown;
      };
      if (type === 'text' && typeof text === 'string') return [text];
      if (type === 'file') {
        const marker =
          `[file ${typeof filename === 'string' ? filename : ''} ${typeof mediaType === 'string' ? mediaType : ''}]`.replace(
            /\s+\]/,
            ']',
          );
        markers.push(marker);
        return [marker];
      }
      return [];
    })
    .join('\n');
  return { text, markers };
}

/** A tool result's output (`{ type, value }` in AI SDK v5) as text. */
function outputText(output: unknown): string {
  const { type, value } = (output ?? {}) as { type?: unknown; value?: unknown };
  if (type === 'text' || type === 'error-text') {
    return typeof value === 'string' ? value : JSON.stringify(value);
  }
  if (type === 'content' && Array.isArray(value)) {
    return textOf(value as { type: string }[]).text;
  }
  if (type !== undefined && value !== undefined) {
    return JSON.stringify(value);
  }
  return typeof output === 'string' ? output : JSON.stringify(output ?? null);
}

/** Tool arguments are an object in APS; anything else is wrapped. */
export function argumentsOf(args: unknown): Record<string, unknown> {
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
