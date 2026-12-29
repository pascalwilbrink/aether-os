import type {
  ConversationMessage,
  ConversationSession,
  MeetingEntity,
} from '@synaxis/meetings';

import type {
  ParsedSegment,
  ParsedSpeaker,
  ParsedTranscript,
} from './recall-media.js';

const MAX_TEXT = 20_000;
const MAX_LABEL = 200;

/**
 * A meeting's conversation with agents as its final transcript
 * (../../../../docs/synaxis.md, Agent meetings on Hephaestus): what people
 * and agents wrote, in order, timed from `startedAt`; the speakers are its
 * authors, already mapped: a person to their participant (by their user),
 * an agent to its participant, a council's facilitator and members to the
 * council. Tool calls and their results are left out, except a council's
 * own record, which becomes sections spoken by the facilitator
 * (`councilSection`): each deliberation round opened and concluded, each
 * decision recorded and each synthesis written, only when its call
 * succeeded. A member's answer in a round is marked with the round.
 */
export function conversationTranscript(
  meeting: Pick<MeetingEntity, 'participants'>,
  session: Pick<ConversationSession, 'agents' | 'people'>,
  messages: readonly ConversationMessage[],
  startedAt: Date,
): ParsedTranscript {
  const active = meeting.participants.filter((p) => p.status !== 'removed');
  const council = active.find((p) => p.kind === 'council') ?? null;
  const people = new Map(session.people.map((p) => [p.userId, p.name]));
  const speakers = new Map<string, ParsedSpeaker>();
  const segments: ParsedSegment[] = [];

  const speakerOf = (message: ConversationMessage): string | null => {
    const { author } = message;
    if (message.role === 'user') {
      if (!author.userId) return null;
      const key = `person:${author.userId}`;
      if (!speakers.has(key)) {
        const participant =
          active.find(
            (p) => p.kind === 'person' && p.subject === author.userId,
          ) ?? null;
        speakers.set(key, {
          speakerKey: key,
          label: (
            participant?.displayName ??
            people.get(author.userId) ??
            'A person'
          ).slice(0, MAX_LABEL),
          email: null,
          participantId: participant?.id ?? null,
        });
      }
      return key;
    }
    if (!author.agentId) return null;
    const key = `agent:${author.agentId}`;
    if (!speakers.has(key)) {
      if (author.kind === 'agent') {
        const participant =
          active.find(
            (p) => p.kind === 'agent' && p.agentId === author.agentId,
          ) ?? null;
        speakers.set(key, {
          speakerKey: key,
          label: (participant?.displayName ?? 'An agent').slice(0, MAX_LABEL),
          email: null,
          participantId: participant?.id ?? null,
        });
      } else {
        const name =
          session.agents.get(author.agentId) ??
          (author.kind === 'facilitator' ? 'Facilitator' : 'A member');
        const role = author.kind === 'facilitator' ? 'facilitator' : 'member';
        speakers.set(key, {
          speakerKey: key,
          label: `${name} (${council?.displayName ?? 'council'} ${role})`.slice(
            0,
            MAX_LABEL,
          ),
          email: null,
          participantId: council?.id ?? null,
        });
      }
    }
    return key;
  };

  // What each tool call answered, to keep only the council's calls that
  // succeeded.
  const results = new Map<string, Record<string, unknown> | null>();
  for (const message of messages) {
    if (message.role === 'tool' && message.toolCallId) {
      results.set(message.toolCallId, objectOf(message.content));
    }
  }
  // Rounds by their ID, numbered as start_round answered: a round's first
  // answer comes after the call that opened it.
  const roundNumbers = new Map<string, number>();
  let openedRound: number | null = null;

  for (const message of messages) {
    if (message.role === 'tool') continue;
    const at = Math.max(0, message.createdAt.getTime() - startedAt.getTime());
    const say = (text: string) =>
      segments.push({
        speakerKey: speakerOf(message),
        startMs: at,
        endMs: at,
        text: text.slice(0, MAX_TEXT),
      });
    if (message.content.trim()) {
      if (message.roundId) {
        if (!roundNumbers.has(message.roundId) && openedRound !== null) {
          roundNumbers.set(message.roundId, openedRound);
          openedRound = null;
        }
        const number = roundNumbers.get(message.roundId);
        say(
          `(${number ? `Round ${number}` : 'In a deliberation round'}) ${message.content}`,
        );
      } else {
        say(message.content);
      }
    }
    if (message.author.kind !== 'facilitator') continue;
    for (const call of message.toolCalls) {
      const section = councilSection(call, results.get(call.id));
      if (!section) continue;
      if (section.opened !== undefined) openedRound = section.opened;
      say(section.text);
    }
  }
  return { speakers: [...speakers.values()], segments, language: null };
}

/**
 * A council's tool call as a section of its meeting's transcript, when it
 * succeeded (its result says so, and isn't a refusal): `start_round` and
 * `conclude_round` with the round's number, `record_decision` with what was
 * decided and why, `write_synthesis` with its text. Null for any other call,
 * a refused one, or one whose arguments or result can't be read.
 */
export function councilSection(
  call: { name: string; arguments: string },
  result: Record<string, unknown> | null | undefined,
): { text: string; opened?: number } | null {
  if (!result || 'refused' in result) return null;
  const args = objectOf(call.arguments);
  if (!args) return null;
  const text = (key: string) =>
    typeof args[key] === 'string' ? args[key].trim() : '';
  const round = typeof result.round === 'number' ? result.round : null;
  switch (call.name) {
    case 'start_round':
      return round && text('question')
        ? { text: `Round ${round} opened: ${text('question')}`, opened: round }
        : null;
    case 'conclude_round':
      return round && result.concluded === true && text('conclusion')
        ? { text: `Round ${round} concluded: ${text('conclusion')}` }
        : null;
    case 'record_decision':
      return typeof result.decision === 'string' && text('title')
        ? {
            text: [
              `Decision recorded: ${text('title')}`,
              text('decision'),
              text('rationale') ? `Why: ${text('rationale')}` : '',
            ]
              .filter(Boolean)
              .join('\n\n'),
          }
        : null;
    case 'write_synthesis':
      return typeof result.synthesis === 'number' && text('content')
        ? { text: `Synthesis ${result.synthesis}:\n\n${text('content')}` }
        : null;
    default:
      return null;
  }
}

function objectOf(json: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
