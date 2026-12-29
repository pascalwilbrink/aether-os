import {
  ms,
  who,
  type ParsedSegment,
  type ParsedSpeaker,
} from './recall-media.js';

/** One finished stretch of a live transcript, with where it came from. */
export interface LiveItem {
  /** Unique within the transcript: the same delivery twice adds nothing. */
  sourceKey: string;
  speaker: ParsedSpeaker | null;
  segment: ParsedSegment;
}

export interface LiveDelivery {
  items: LiveItem[];
  language: string | null;
}

const MAX_TEXT = 20_000;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Recall.ai's real-time event (`../../../../docs/synaxis.md`, Live
 * transcripts and rooms): a `transcript.data` event's words, from one
 * participant, as one segment; timed from the recording's start, as the
 * final transcript is. Partial results and every other event are nothing,
 * as is anything malformed. Its words are untrusted data.
 */
export function parseRealtimeEvent(json: unknown): LiveDelivery | null {
  if (!isObject(json) || json.event !== 'transcript.data') return null;
  const data =
    isObject(json.data) && isObject(json.data.data) ? json.data.data : null;
  if (!data || !Array.isArray(data.words)) return null;
  const words = data.words.filter(isObject);
  const text = words
    .map((word) => (typeof word.text === 'string' ? word.text.trim() : ''))
    .filter(Boolean)
    .join(' ')
    .slice(0, MAX_TEXT);
  if (!text) return null;
  const speaker = who(data);
  const startMs = ms(words[0].start_timestamp) ?? 0;
  const endMs = Math.max(startMs, ms(words.at(-1)!.end_timestamp) ?? startMs);
  const language =
    typeof data.language_code === 'string'
      ? data.language_code.slice(0, 20)
      : null;
  return {
    language,
    items: [
      {
        // A participant says one thing at a time: who and when is the key.
        sourceKey: `recall:${speaker?.speakerKey ?? '-'}:${startMs}`,
        speaker,
        segment: {
          speakerKey: speaker?.speakerKey ?? null,
          startMs,
          endMs,
          text,
        },
      },
    ],
  };
}
