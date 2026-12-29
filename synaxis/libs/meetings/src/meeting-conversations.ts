import { Logger, ServiceUnavailableException } from '@nestjs/common';

import {
  createHephaestusHttpClient,
  fetchFailure,
  HephaestusApi,
  type ServiceTokens,
} from '@synaxis/core';

import { MeetingConversationInvalidError } from './meeting.errors.js';

/** One of the people taking part in a meeting's conversation. */
export interface ConversationPerson {
  userId: string;
  name: string;
}

export interface OpenConversation {
  projectId: string;
  meetingId: string;
  agentId?: string;
  councilId?: string;
  startedBy: string;
  people: ConversationPerson[];
  title: string;
  brief: string;
}

/** A meeting's session as Synaxis needs it. */
export interface ConversationSession {
  sessionId: string;
  councilVersionId: string | null;
  /** A council's facilitator and members: agent ID → name. */
  agents: Map<string, string>;
  people: ConversationPerson[];
}

/** One message of the conversation, oldest first. */
export interface ConversationMessage {
  role: 'user' | 'assistant' | 'tool';
  author: {
    kind: 'user' | 'agent' | 'facilitator' | 'member';
    agentId: string | null;
    userId: string | null;
  };
  content: string;
  /** An assistant message's tool calls: a council's rounds, decisions and syntheses among them. */
  toolCalls: { id: string; name: string; arguments: string }[];
  /** A tool message's call. */
  toolCallId: string | null;
  roundId: string | null;
  createdAt: Date;
}

/**
 * Meetings' conversations with agents (../../../../docs/synaxis.md, Agent
 * meetings on Hephaestus): Hephaestus's sessions, opened, given the
 * meeting's people, read and ended with Synaxis's own token. A refusal
 * (the agent not published, …) is `MEETING_CONVERSATION_INVALID`;
 * Hephaestus not answering a 503.
 */
export abstract class MeetingConversations {
  abstract readonly available: boolean;
  abstract open(
    organizationId: string,
    request: OpenConversation,
  ): Promise<ConversationSession>;
  abstract setPeople(
    organizationId: string,
    sessionId: string,
    people: ConversationPerson[],
  ): Promise<void>;
  /** Ends it (an ended one is fine) and gives it with its whole conversation. */
  abstract close(
    organizationId: string,
    sessionId: string,
  ): Promise<{ session: ConversationSession; messages: ConversationMessage[] }>;
}

const unavailable = (reason: string) =>
  new ServiceUnavailableException(
    `Meetings' conversations can't be reached right now (${reason}). Try again in a moment.`,
  );

interface Answer<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/** Hephaestus's platform API for meetings' sessions. */
export class HephaestusConversations extends MeetingConversations {
  readonly available = true;
  private readonly logger = new Logger(HephaestusConversations.name);
  private readonly client: ReturnType<typeof createHephaestusHttpClient>;

  constructor(
    baseUrl: string,
    private readonly tokens: ServiceTokens,
    timeoutMs = 15_000,
  ) {
    super();
    this.client = createHephaestusHttpClient({
      baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
      auth: () => tokens.token(),
    });
  }

  async open(
    organizationId: string,
    request: OpenConversation,
  ): Promise<ConversationSession> {
    const answer = await this.call(() =>
      HephaestusApi.createMeetingSession({
        client: this.client,
        path: { organizationId },
        body: request,
      }),
    );
    if ([400, 404, 409].includes(answer.response.status)) {
      throw new MeetingConversationInvalidError(
        `Hephaestus refused the meeting's conversation: ${detailOf(answer.error) ?? answer.response.status}`,
      );
    }
    return sessionOf(this.ok(answer));
  }

  async setPeople(
    organizationId: string,
    sessionId: string,
    people: ConversationPerson[],
  ): Promise<void> {
    const answer = await this.call(() =>
      HephaestusApi.setMeetingSessionPeople({
        client: this.client,
        path: { organizationId, sessionId },
        body: { people },
      }),
    );
    // An ended session keeps its people.
    if (answer.response.status === 409) return;
    this.ok(answer);
  }

  async close(organizationId: string, sessionId: string) {
    const session = sessionOf(
      this.ok(
        await this.call(() =>
          HephaestusApi.endMeetingSession({
            client: this.client,
            path: { organizationId, sessionId },
          }),
        ),
      ),
    );
    const messages: ConversationMessage[] = [];
    let cursor: string | undefined;
    do {
      const page = this.ok(
        await this.call(() =>
          HephaestusApi.listMeetingSessionMessages({
            client: this.client,
            path: { organizationId, sessionId },
            query: { limit: 100, ...(cursor ? { cursor } : {}) },
          }),
        ),
      );
      for (const message of page.items) {
        messages.push({
          role: message.role,
          author: {
            kind: message.author.kind,
            agentId: message.author.agentId,
            userId: message.author.userId,
          },
          content: message.content,
          toolCalls: message.toolCalls.map((call) => ({
            id: call.id,
            name: call.name,
            arguments: call.arguments,
          })),
          toolCallId: message.toolCallId,
          roundId: message.roundId,
          createdAt: new Date(message.createdAt),
        });
      }
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return { session, messages };
  }

  private ok<T>(answer: Answer<T> & { response: Response }): T {
    if (!answer.response.ok || answer.data === undefined) {
      this.logger.warn(`Hephaestus answered ${answer.response.status}`);
      throw unavailable(`Hephaestus answered ${answer.response.status}`);
    }
    return answer.data;
  }

  private async call<T>(
    request: () => Promise<Answer<T>>,
  ): Promise<Answer<T> & { response: Response }> {
    let refreshed = false;
    for (;;) {
      const answer = await request().catch((error: unknown): Answer<T> => ({
        error,
      }));
      const response = answer.response;
      if (!response) {
        const reason = fetchFailure(answer.error);
        this.logger.warn(`Hephaestus didn't answer: ${reason}`);
        throw unavailable(reason);
      }
      if (response.status === 401 && !refreshed) {
        refreshed = true;
        this.tokens.invalidate();
        continue;
      }
      return { ...answer, response };
    }
  }
}

/** Without `HEPHAESTUS_URL`: no meeting has a conversation. */
export class UnconfiguredMeetingConversations extends MeetingConversations {
  readonly available = false;
  open(): Promise<ConversationSession> {
    return Promise.reject(unavailable('HEPHAESTUS_URL is not set'));
  }
  setPeople(): Promise<void> {
    return Promise.reject(unavailable('HEPHAESTUS_URL is not set'));
  }
  close(): Promise<{
    session: ConversationSession;
    messages: ConversationMessage[];
  }> {
    return Promise.reject(unavailable('HEPHAESTUS_URL is not set'));
  }
}

function sessionOf(
  session: HephaestusApi.SessionResponse,
): ConversationSession {
  return {
    sessionId: session.id,
    councilVersionId: session.councilVersionId,
    agents: new Map(
      session.members.map((member) => [member.agentId, member.name]),
    ),
    people: session.people,
  };
}

function detailOf(error: unknown): string | null {
  return typeof error === 'object' &&
    error !== null &&
    'detail' in error &&
    typeof error.detail === 'string'
    ? error.detail
    : null;
}
