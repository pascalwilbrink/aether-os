import { describe, expect, it } from 'vitest';

import type { ConversationMessage } from '@synaxis/meetings';

import {
  conversationTranscript,
  councilSection,
} from './conversation-transcript.js';

const started = new Date('2026-12-29T10:00:00Z');
const at = (seconds: number) => new Date(started.getTime() + seconds * 1000);

const facilitator = {
  kind: 'facilitator' as const,
  agentId: 'chair',
  userId: null,
};
const critic = { kind: 'member' as const, agentId: 'critic', userId: null };

function message(
  seconds: number,
  fields: Partial<ConversationMessage>,
): ConversationMessage {
  return {
    role: 'assistant',
    author: facilitator,
    content: '',
    toolCalls: [],
    toolCallId: null,
    roundId: null,
    createdAt: at(seconds),
    ...fields,
  };
}

const call = (id: string, name: string, args: unknown) => ({
  id,
  name,
  arguments: JSON.stringify(args),
});
const result = (seconds: number, toolCallId: string, value: unknown) =>
  message(seconds, {
    role: 'tool',
    toolCallId,
    content: JSON.stringify(value),
  });

describe('councilSection', () => {
  it('makes a section of what the council recorded', () => {
    expect(
      councilSection(call('1', 'start_round', { question: 'Ship it?' }), {
        round: 2,
        answers: [],
      }),
    ).toEqual({ text: 'Round 2 opened: Ship it?', opened: 2 });
    expect(
      councilSection(call('2', 'conclude_round', { conclusion: 'Not yet.' }), {
        round: 2,
        concluded: true,
      }),
    ).toEqual({ text: 'Round 2 concluded: Not yet.' });
    expect(
      councilSection(
        call('3', 'record_decision', {
          title: 'Wait a week',
          decision: 'We ship on the 5th.',
          rationale: 'The tests.',
        }),
        { decision: 'item', status: 'proposed' },
      ),
    ).toEqual({
      text: 'Decision recorded: Wait a week\n\nWe ship on the 5th.\n\nWhy: The tests.',
    });
    expect(
      councilSection(call('4', 'write_synthesis', { content: '## Done' }), {
        synthesis: 1,
        written: true,
      }),
    ).toEqual({ text: 'Synthesis 1:\n\n## Done' });
  });

  it('leaves out what was refused, failed or isn’t the council’s', () => {
    const start = call('1', 'start_round', { question: 'Ship it?' });
    expect(councilSection(start, { refused: 'A round is open.' })).toBeNull();
    expect(councilSection(start, { error: 'boom' })).toBeNull();
    expect(councilSection(start, null)).toBeNull();
    expect(councilSection(start, undefined)).toBeNull();
    expect(
      councilSection({ name: 'start_round', arguments: '{' }, { round: 1 }),
    ).toBeNull();
    expect(
      councilSection(call('2', 'ask_member', { question: 'Hm?' }), {
        member: 'Critic',
        answer: 'No.',
      }),
    ).toBeNull();
  });
});

describe('conversationTranscript', () => {
  it('numbers rounds and puts the council’s record in its place', () => {
    const roundId = 'round-a';
    const transcript = conversationTranscript(
      { participants: [] },
      {
        agents: new Map([
          ['chair', 'Chair'],
          ['critic', 'Critic'],
        ]),
        people: [],
      },
      [
        message(1, {
          content: 'Let us deliberate.',
          toolCalls: [
            call('c1', 'start_round', { question: 'Ship it?' }),
            call('c0', 'start_round', { question: 'Refused one' }),
          ],
        }),
        message(2, { author: critic, content: 'Too much scope.', roundId }),
        result(3, 'c1', { round: 1, answers: [] }),
        result(3, 'c0', { refused: 'A round is open.' }),
        message(4, {
          toolCalls: [
            call('c2', 'conclude_round', { conclusion: 'Cut scope.' }),
            call('c3', 'write_synthesis', { content: 'We cut scope.' }),
          ],
        }),
        result(5, 'c2', { round: 1, concluded: true }),
        result(5, 'c3', { synthesis: 1, written: true }),
      ],
      started,
    );
    expect(transcript.segments.map((s) => [s.startMs, s.text])).toEqual([
      [1000, 'Let us deliberate.'],
      [1000, 'Round 1 opened: Ship it?'],
      [2000, '(Round 1) Too much scope.'],
      [4000, 'Round 1 concluded: Cut scope.'],
      [4000, 'Synthesis 1:\n\nWe cut scope.'],
    ]);
    expect(transcript.segments[3].speakerKey).toBe('agent:chair');
    expect(transcript.speakers.map((s) => s.label)).toEqual([
      'Chair (council facilitator)',
      'Critic (council member)',
    ]);
  });
});
