import { randomUUID } from 'node:crypto';

import { ServiceUnavailableException } from '@nestjs/common';

import {
  MeetingConversationInvalidError,
  MeetingConversations,
  type ConversationMessage,
  type ConversationPerson,
  type ConversationSession,
  type OpenConversation,
} from '@synaxis/meetings';

interface FakeSession {
  request: OpenConversation;
  session: ConversationSession;
  ended: boolean;
  messages: ConversationMessage[];
}

/** Hephaestus's meetings' sessions, in memory. */
export class FakeConversations extends MeetingConversations {
  readonly available = true;
  /** What the next opens do. */
  next: 'ok' | 'refuse' | 'down' = 'ok';
  /** Closing (reading) fails this many more times. */
  closeFailures = 0;
  /** A council's members, given to its sessions. */
  councilAgents = new Map<string, string>();
  readonly sessions = new Map<string, FakeSession>();
  readonly peopleSet: { sessionId: string; people: ConversationPerson[] }[] =
    [];

  open(
    _organizationId: string,
    request: OpenConversation,
  ): Promise<ConversationSession> {
    if (this.next === 'refuse') {
      return Promise.reject(
        new MeetingConversationInvalidError(
          "Hephaestus refused the meeting's conversation: Agent has no published version",
        ),
      );
    }
    if (this.next === 'down') {
      return Promise.reject(new ServiceUnavailableException('down'));
    }
    const earlier = [...this.sessions.values()].find(
      (s) => s.request.meetingId === request.meetingId,
    );
    if (earlier) return Promise.resolve(earlier.session);
    const session: ConversationSession = {
      sessionId: randomUUID(),
      councilVersionId: request.councilId ? randomUUID() : null,
      agents: request.councilId ? new Map(this.councilAgents) : new Map(),
      people: request.people,
    };
    this.sessions.set(session.sessionId, {
      request,
      session,
      ended: false,
      messages: [],
    });
    return Promise.resolve(session);
  }

  setPeople(
    _organizationId: string,
    sessionId: string,
    people: ConversationPerson[],
  ): Promise<void> {
    this.peopleSet.push({ sessionId, people });
    const session = this.sessions.get(sessionId);
    if (session) session.session.people = people;
    return Promise.resolve();
  }

  close(_organizationId: string, sessionId: string) {
    if (this.closeFailures > 0) {
      this.closeFailures -= 1;
      return Promise.reject(new ServiceUnavailableException('down'));
    }
    const session = this.sessions.get(sessionId);
    if (!session) return Promise.reject(new Error(`No session ${sessionId}`));
    session.ended = true;
    return Promise.resolve({
      session: session.session,
      messages: session.messages,
    });
  }

  /** Someone or some agent wrote in a session. */
  say(sessionId: string, message: Partial<ConversationMessage>): void {
    this.sessions.get(sessionId)?.messages.push({
      role: 'user',
      author: { kind: 'user', agentId: null, userId: null },
      content: '',
      toolCalls: [],
      toolCallId: null,
      roundId: null,
      createdAt: new Date(),
      ...message,
    });
  }
}
