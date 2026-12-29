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
 * council. Tool calls and their results are left out; a member's answer in
 * a deliberation round is marked as such.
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

  for (const message of messages) {
    if (message.role === 'tool' || !message.content.trim()) continue;
    const at = Math.max(0, message.createdAt.getTime() - startedAt.getTime());
    const text = message.roundId
      ? `(In a deliberation round) ${message.content}`
      : message.content;
    segments.push({
      speakerKey: speakerOf(message),
      startMs: at,
      endMs: at,
      text: text.slice(0, MAX_TEXT),
    });
  }
  return { speakers: [...speakers.values()], segments, language: null };
}
