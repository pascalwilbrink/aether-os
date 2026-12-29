/**
 * Recall.ai's transcript and participant events (JSON files its media
 * links point at), read into Synaxis's shapes. Everything in them is
 * untrusted: names and words are data, never instructions, cut to sizes
 * that fit, and anything malformed is skipped rather than trusted.
 */

export interface ParsedSpeaker {
  speakerKey: string;
  label: string;
  /** Lowercased, when the call showed one. */
  email: string | null;
  /** The participant it's known to be (a conversation's authors); else mapped by `email`. */
  participantId?: string | null;
}

export interface ParsedSegment {
  speakerKey: string | null;
  startMs: number;
  endMs: number;
  text: string;
}

export interface ParsedTranscript {
  speakers: ParsedSpeaker[];
  segments: ParsedSegment[];
  language: string | null;
}

export interface ParsedAttendance {
  speakerKey: string;
  name: string;
  email: string | null;
  action: 'joined' | 'left';
  at: Date;
}

const MAX_TEXT = 20_000;
const MAX_LABEL = 200;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const str = (value: unknown, max = MAX_LABEL): string | null =>
  typeof value === 'string' && value.trim() !== ''
    ? value.trim().slice(0, max)
    : typeof value === 'number'
      ? String(value)
      : null;

const email = (value: unknown): string | null => {
  const text = str(value, 320);
  return text && /^[^@\s]+@[^@\s]+$/.test(text) ? text.toLowerCase() : null;
};

/** Seconds (Recall's `relative`, or older `start_time`) as milliseconds. */
export function ms(value: unknown): number | null {
  const seconds = isObject(value) ? value.relative : value;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
    ? Math.round(seconds * 1000)
    : null;
}

/** The participant an entry names: Recall's `participant`, or older `speaker`/`speaker_id`. */
export function who(entry: Json): ParsedSpeaker | null {
  const participant = isObject(entry.participant) ? entry.participant : null;
  const key = str(participant?.id ?? entry.speaker_id ?? entry.speaker);
  if (!key) return null;
  return {
    speakerKey: key,
    label: str(participant?.name ?? entry.speaker) ?? `Speaker ${key}`,
    email: email(participant?.email),
  };
}

/** Recall's transcript: a list of turns, each a speaker and their words. */
export function parseRecallTranscript(json: unknown): ParsedTranscript {
  const turns = Array.isArray(json)
    ? json
    : isObject(json) && Array.isArray(json.transcript)
      ? json.transcript
      : [];
  const speakers = new Map<string, ParsedSpeaker>();
  const segments: ParsedSegment[] = [];
  let language: string | null = null;
  for (const turn of turns) {
    if (!isObject(turn) || !Array.isArray(turn.words)) continue;
    const speaker = who(turn);
    if (speaker && !speakers.has(speaker.speakerKey)) {
      speakers.set(speaker.speakerKey, speaker);
    } else if (speaker?.email && !speakers.get(speaker.speakerKey)?.email) {
      speakers.set(speaker.speakerKey, speaker);
    }
    language ??= str(turn.language_code ?? turn.language, 20);
    const words = turn.words.filter(isObject);
    const text = words
      .map((word) => (typeof word.text === 'string' ? word.text.trim() : ''))
      .filter(Boolean)
      .join(' ')
      .slice(0, MAX_TEXT);
    if (!text) continue;
    const first = words[0];
    const last = words.at(-1)!;
    const startMs = ms(first.start_timestamp ?? first.start_time) ?? 0;
    const endMs = Math.max(
      startMs,
      ms(last.end_timestamp ?? last.end_time) ?? startMs,
    );
    segments.push({
      speakerKey: speaker?.speakerKey ?? null,
      startMs,
      endMs,
      text,
    });
  }
  segments.sort((a, b) => a.startMs - b.startMs);
  return { speakers: [...speakers.values()], segments, language };
}

/** Recall's participant events: joins and leaves (speech and the rest skipped). */
export function parseParticipantEvents(json: unknown): ParsedAttendance[] {
  const events = Array.isArray(json) ? json : [];
  const out: ParsedAttendance[] = [];
  for (const event of events) {
    if (!isObject(event)) continue;
    const action =
      event.action === 'join'
        ? 'joined'
        : event.action === 'leave'
          ? 'left'
          : null;
    if (!action) continue;
    const speaker = who(event);
    const stamp = isObject(event.timestamp)
      ? event.timestamp.absolute
      : event.timestamp;
    const at = typeof stamp === 'string' ? new Date(stamp) : null;
    if (!speaker || !at || Number.isNaN(at.getTime())) continue;
    out.push({
      speakerKey: speaker.speakerKey,
      name: speaker.label,
      email: speaker.email,
      action,
      at,
    });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}
