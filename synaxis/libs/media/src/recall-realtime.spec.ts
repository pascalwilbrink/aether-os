import { describe, expect, it } from 'vitest';

import { parseRealtimeEvent } from './recall-realtime.js';

const event = (fields: Record<string, unknown> = {}) => ({
  event: 'transcript.data',
  data: {
    data: {
      words: [
        {
          text: 'Ship it',
          start_timestamp: { relative: 12.5 },
          end_timestamp: { relative: 13 },
        },
        {
          text: 'on Friday.',
          start_timestamp: { relative: 13.1 },
          end_timestamp: { relative: 14.25 },
        },
      ],
      language_code: 'en',
      participant: {
        id: 100,
        name: 'Ada',
        email: 'Ada@Example.com',
        is_host: true,
      },
      ...fields,
    },
    transcript: { id: 't', metadata: {} },
    bot: { id: 'b', metadata: {} },
  },
});

describe('parseRealtimeEvent', () => {
  it('makes one segment of a finished stretch, keyed by who and when', () => {
    expect(parseRealtimeEvent(event())).toEqual({
      language: 'en',
      items: [
        {
          sourceKey: 'recall:100:12500',
          speaker: {
            speakerKey: '100',
            label: 'Ada',
            email: 'ada@example.com',
          },
          segment: {
            speakerKey: '100',
            startMs: 12500,
            endMs: 14250,
            text: 'Ship it on Friday.',
          },
        },
      ],
    });
  });

  it('takes nothing else: partials, other events, nothing said, malformed', () => {
    expect(
      parseRealtimeEvent({ ...event(), event: 'transcript.partial_data' }),
    ).toBeNull();
    expect(
      parseRealtimeEvent({ event: 'participant_events.join', data: {} }),
    ).toBeNull();
    expect(parseRealtimeEvent(event({ words: [{ text: '  ' }] }))).toBeNull();
    expect(parseRealtimeEvent(event({ words: 'nope' }))).toBeNull();
    expect(parseRealtimeEvent('nope')).toBeNull();
  });

  it('keeps a speaker it can’t name as nobody', () => {
    const parsed = parseRealtimeEvent(event({ participant: null }));
    expect(parsed?.items[0]).toMatchObject({
      sourceKey: 'recall:-:12500',
      speaker: null,
    });
  });
});
