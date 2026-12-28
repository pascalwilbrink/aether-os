import { describe, expect, it } from 'vitest';

import {
  parseParticipantEvents,
  parseRecallTranscript,
} from './recall-media.js';
import {
  clock,
  participantByEmail,
  suggestedParticipant,
  transcriptMarkdown,
} from './speakers.js';

const word = (text: string, start: number, end: number) => ({
  text,
  start_timestamp: { relative: start },
  end_timestamp: { relative: end },
});

describe("Recall.ai's media", () => {
  it('reads a transcript into speakers and segments, in time order', () => {
    const parsed = parseRecallTranscript([
      {
        participant: { id: 200, name: 'Bo', email: null },
        words: [word('Later', 9, 9.5)],
      },
      {
        participant: { id: 100, name: 'Ada', email: 'Ada@Example.com' },
        language_code: 'en-US',
        words: [word('Hello', 1.2, 1.5), word('all', 1.6, 2)],
      },
      { participant: { id: 100 }, words: [] },
      'nonsense',
    ]);
    expect(parsed.speakers).toEqual([
      { speakerKey: '200', label: 'Bo', email: null },
      { speakerKey: '100', label: 'Ada', email: 'ada@example.com' },
    ]);
    expect(parsed.segments).toEqual([
      { speakerKey: '100', startMs: 1200, endMs: 2000, text: 'Hello all' },
      { speakerKey: '200', startMs: 9000, endMs: 9500, text: 'Later' },
    ]);
    expect(parsed.language).toBe('en-US');
  });

  it('reads joins and leaves, skipping the rest', () => {
    expect(
      parseParticipantEvents([
        {
          action: 'leave',
          participant: { id: 1, name: 'Ada' },
          timestamp: { absolute: '2026-12-28T10:30:00Z' },
        },
        {
          action: 'join',
          participant: { id: 1, name: 'Ada', email: 'ada@example.com' },
          timestamp: { absolute: '2026-12-28T10:00:00Z' },
        },
        { action: 'speech_on', participant: { id: 1 }, timestamp: {} },
        {
          action: 'join',
          participant: { id: 2 },
          timestamp: { absolute: 'never' },
        },
      ]),
    ).toEqual([
      {
        speakerKey: '1',
        name: 'Ada',
        email: 'ada@example.com',
        action: 'joined',
        at: new Date('2026-12-28T10:00:00Z'),
      },
      {
        speakerKey: '1',
        name: 'Ada',
        email: null,
        action: 'left',
        at: new Date('2026-12-28T10:30:00Z'),
      },
    ]);
  });
});

describe('speakers', () => {
  const candidates = [
    { id: 'p1', displayName: 'Ada Lovelace', email: 'ada@example.com' },
    { id: 'p2', displayName: 'Bo', email: null },
    { id: 'p3', displayName: 'bo', email: null },
  ];

  it('maps by address only when certain, and suggests by name', () => {
    expect(participantByEmail('ada@example.com', candidates)).toBe('p1');
    expect(participantByEmail(null, candidates)).toBeNull();
    expect(suggestedParticipant('ada  lovelace', candidates)).toBe('p1');
    expect(suggestedParticipant('Bo', candidates)).toBeNull(); // two of them
  });

  it('writes Markdown with times', () => {
    expect(clock(3_723_000)).toBe('1:02:03');
    expect(
      transcriptMarkdown(
        'Weekly',
        [{ speakerKey: 'a', startMs: 61_000, text: 'Hi\nthere' }],
        () => 'Ada *',
      ),
    ).toBe('# Weekly\n\n**Ada ** (01:01): Hi there\n');
  });
});
