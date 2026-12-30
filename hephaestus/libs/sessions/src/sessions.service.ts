import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, IsNull, Not, type Repository } from 'typeorm';

import {
  AccessControl,
  findPage,
  HephaestusEvents,
  mapPage,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@hephaestus/core';
import { ProjectsService } from '@hephaestus/tenancy';

import type { CouncilPlanEntity } from './council-plan.entity.js';
import type { Round } from './deliberation.js';
import type { SessionMode } from './modes.js';
import type { WrittenSynthesis } from './decisions.js';
import type { ProposedPlan } from './plans.js';
import type { SessionHistoryMessage } from './session-agent.js';
import { SessionMessagesService } from './session-messages.service.js';
import { SessionSubjects } from './session-subjects.js';
import {
  SessionBusyError,
  SessionEndedError,
  SessionModeInvalidError,
} from './session.errors.js';
import { SessionEntity, type SessionEndedReason } from './session.entity.js';
import { SessionMapper } from './session.mapper.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A run that may start: the session, and the agent's history with the new messages. */
export interface StartedRun {
  session: SessionEntity;
  history: SessionHistoryMessage[];
  /** A council session's deliberation rounds so far. */
  rounds: Round[];
  /** A council session's plans so far. */
  plans: CouncilPlanEntity[];
  /** How many syntheses a council session has. */
  syntheses: number;
}

/** What a run changed besides its messages, kept when it ends. */
export interface RunOutcome {
  /** Members it brought into the conversation. */
  invited?: ReadonlySet<string>;
  /** Deliberation rounds it opened or concluded. */
  rounds?: readonly Round[];
  /** The mode the facilitator switched to. */
  mode?: SessionMode | null;
  /** Plans the facilitator proposed. */
  plans?: readonly ProposedPlan[];
  /** Syntheses the facilitator wrote. */
  syntheses?: readonly WrittenSynthesis[];
}

/**
 * Sessions (../../../../docs/interaction.md): a person's conversations with
 * an agent in a project. Only the person who started one sees it (anyone
 * else gets a 404, as for a resource that doesn't exist); one run at a time
 * (`runningSince`, under the session's row lock).
 */
@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(SessionEntity)
    private readonly sessions: Repository<SessionEntity>,
    private readonly messages: SessionMessagesService,
    private readonly mapper: SessionMapper,
    private readonly subjects: SessionSubjects,
    private readonly projects: ProjectsService,
    private readonly access: AccessControl,
    private readonly events: HephaestusEvents,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    projectId: string,
    body: ApiTypes.CreateSessionRequest,
  ): Promise<ApiTypes.SessionResponse> {
    const person = this.person();
    await this.projects.assertAcceptsWrites(organizationId, projectId);
    const subject = await this.subjects.pin(organizationId, body);
    const entity = await this.sessions.save(
      this.mapper.toEntity({
        organizationId,
        projectId,
        ...subject,
        startedBy: person,
        title: body.title ?? null,
        now: new Date(),
      }),
    );
    await this.announceStarted(entity);
    return this.mapper.toResponse(entity);
  }

  /**
   * An agent called over AG-UI by its route (docs/agent-calls.md): the
   * session whose ID is the input's `threadId`, opened on first use for
   * the caller with the agent's published version pinned, or continued
   * when the caller opened it with the same agent; anyone else's, or
   * another agent's, is a 404. Runs then go through `startRun` as any
   * session's.
   */
  @Transactional()
  async openForAgentCall(
    organizationId: string,
    projectId: string,
    target: { agentId: string } | { councilId: string },
    threadId: string,
  ): Promise<void> {
    const caller = this.caller();
    const agentId = 'agentId' in target ? target.agentId : null;
    const councilId = 'councilId' in target ? target.councilId : null;
    // A key naming agents calls only those: never a council, whose members
    // are other agents (Krepis checks an `:agentId` route itself).
    if (councilId && this.access.principal().agentIds) {
      throw new NotFoundException(`Council ${councilId} not found`);
    }
    const matches = (session: SessionEntity | null) =>
      session !== null &&
      session.organizationId === organizationId &&
      session.projectId === projectId &&
      session.startedBy === caller &&
      session.meetingId === null &&
      (councilId
        ? session.councilId === councilId
        : session.councilId === null && session.agentId === agentId);
    if (!UUID.test(threadId)) {
      throw new ValidationProblemException([
        {
          pointer: '/threadId',
          parameter: null,
          code: 'INVALID',
          detail: 'threadId must be a UUID: the session it opens or continues.',
        },
      ]);
    }
    const existing = await this.sessions.findOneBy({ id: threadId });
    if (existing) {
      if (!matches(existing)) {
        throw new NotFoundException(`Session ${threadId} not found`);
      }
      return;
    }
    await this.projects.assertAcceptsWrites(organizationId, projectId);
    const subject = await this.subjects.pin(organizationId, target);
    const entity = this.mapper.toEntity({
      organizationId,
      projectId,
      ...subject,
      startedBy: caller,
      title: null,
      now: new Date(),
    });
    entity.id = threadId;
    // Two first calls with the same threadId: one opens it.
    const inserted = await this.sessions
      .createQueryBuilder()
      .insert()
      .values(entity)
      .orIgnore()
      .returning('id')
      .execute();
    if ((inserted.raw as unknown[]).length === 0) {
      const raced = await this.sessions.findOneBy({ id: threadId });
      if (!matches(raced)) {
        throw new NotFoundException(`Session ${threadId} not found`);
      }
      return;
    }
    await this.announceStarted(entity);
  }

  private async announceStarted(entity: SessionEntity): Promise<void> {
    await this.events.emit({
      eventType: 'session.started',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: {
        sessionId: entity.id,
        agentId: entity.agentId,
        agentVersionId: entity.agentVersionId,
        councilId: entity.councilId,
        councilVersionId: entity.councilVersionId,
        startedBy: entity.startedBy,
        ...(entity.meetingId ? { meetingId: entity.meetingId } : {}),
      },
    });
  }

  async list(
    organizationId: string,
    projectId: string,
    query: PageRequest & { status?: ApiTypes.SessionStatus },
  ): Promise<Page<ApiTypes.SessionResponse>> {
    const { status, ...page } = query;
    const entities = await findPage(
      this.sessions,
      {
        where: {
          organizationId,
          projectId,
          startedBy: this.access.principal().sub,
          ...(status ? { status } : {}),
        },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity));
  }

  async findById(
    organizationId: string,
    projectId: string,
    sessionId: string,
  ): Promise<ApiTypes.SessionResponse> {
    return this.mapper.toResponse(
      await this.load(organizationId, projectId, sessionId),
    );
  }

  async messagesOf(
    organizationId: string,
    projectId: string,
    sessionId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.SessionMessage>> {
    await this.load(organizationId, projectId, sessionId);
    return this.messages.page(sessionId, page);
  }

  /**
   * Switches a council session's mode (the person's choice), among those
   * its council allows; not while it answers.
   */
  @Transactional()
  async setMode(
    organizationId: string,
    projectId: string,
    sessionId: string,
    mode: SessionMode,
  ): Promise<ApiTypes.SessionResponse> {
    const session = await this.load(organizationId, projectId, sessionId, true);
    if (!session.councilVersionId) {
      throw new SessionModeInvalidError('Only a council session has modes.');
    }
    if (session.status === 'ended') {
      throw new SessionEndedError(sessionId);
    }
    if (session.mode === mode) {
      return this.mapper.toResponse(session);
    }
    if (this.mapper.running(session)) {
      throw new SessionBusyError(sessionId);
    }
    const problem = await this.subjects.modeProblem(
      organizationId,
      session.councilVersionId,
      mode,
    );
    if (problem) {
      throw new SessionModeInvalidError(problem);
    }
    session.mode = mode;
    return this.mapper.toResponse(await this.sessions.save(session));
  }

  /** A council session's deliberation rounds, oldest first. */
  async roundsOf(
    organizationId: string,
    projectId: string,
    sessionId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.DeliberationRound>> {
    await this.load(organizationId, projectId, sessionId);
    return this.messages.roundsPage(sessionId, page);
  }

  /** How many deliberation rounds the session has held. */
  async roundsHeld(sessionId: string): Promise<number> {
    return (await this.messages.roundsOf(sessionId)).length;
  }

  async synthesesOf(
    organizationId: string,
    projectId: string,
    sessionId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.SessionSynthesis>> {
    await this.load(organizationId, projectId, sessionId);
    return this.messages.synthesesPage(sessionId, page);
  }

  /** Ends it (`closed`); an ended session is returned as it is. */
  @Transactional()
  async end(
    organizationId: string,
    projectId: string,
    sessionId: string,
  ): Promise<ApiTypes.SessionResponse> {
    const session = await this.load(organizationId, projectId, sessionId, true);
    if (session.status === 'active') {
      await this.markEnded(session, 'closed');
    }
    return this.mapper.toResponse(session);
  }

  /**
   * Opens a meeting's session for Synaxis (../../../../docs/synaxis.md,
   * Agent meetings on Hephaestus), or returns the one the meeting has.
   */
  @Transactional()
  async openForMeeting(
    organizationId: string,
    body: ApiTypes.MeetingSessionRequest,
  ): Promise<{ session: ApiTypes.SessionResponse; created: boolean }> {
    const earlier = await this.sessions.findOne({
      where: { organizationId, meetingId: body.meetingId },
    });
    if (earlier) {
      return { session: this.mapper.toResponse(earlier), created: false };
    }
    await this.projects.assertAcceptsWrites(organizationId, body.projectId);
    const subject = await this.subjects.pin(organizationId, body);
    const entity = await this.sessions.save(
      this.mapper.toEntity({
        organizationId,
        projectId: body.projectId,
        ...subject,
        startedBy: body.startedBy,
        title: body.title ?? null,
        meeting: {
          meetingId: body.meetingId,
          people: uniquePeople(body.people),
          brief: body.brief,
        },
        now: new Date(),
      }),
    );
    await this.announceStarted(entity);
    return { session: this.mapper.toResponse(entity), created: true };
  }

  /** Replaces a meeting's session's people; an ended one changes no more. */
  @Transactional()
  async setPeople(
    organizationId: string,
    sessionId: string,
    people: readonly ApiTypes.SessionPerson[],
  ): Promise<ApiTypes.SessionResponse> {
    const session = await this.loadMeeting(organizationId, sessionId, true);
    if (session.status === 'ended') {
      throw new SessionEndedError(sessionId);
    }
    session.people = uniquePeople(people);
    return this.mapper.toResponse(await this.sessions.save(session));
  }

  /** A meeting's session's messages, for its final transcript. */
  async meetingMessages(
    organizationId: string,
    sessionId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.SessionMessage>> {
    await this.loadMeeting(organizationId, sessionId);
    return this.messages.page(sessionId, page);
  }

  /** Ends a meeting's session when its meeting ends (`closed`). */
  @Transactional()
  async endMeeting(
    organizationId: string,
    sessionId: string,
  ): Promise<ApiTypes.SessionResponse> {
    const session = await this.loadMeeting(organizationId, sessionId, true);
    if (session.status === 'active') {
      session.runningSince = null;
      await this.markEnded(session, 'closed');
    }
    return this.mapper.toResponse(session);
  }

  /**
   * Starts a run: checks the input against the session (`threadId`, its
   * person, not ended, not running), adds the new `user` messages and the
   * frontend's `tool` answers, and takes the run lock.
   */
  @Transactional()
  async startRun(
    organizationId: string,
    projectId: string,
    sessionId: string,
    input: ApiTypes.RunAgentInput,
  ): Promise<StartedRun> {
    if (input.threadId !== sessionId) {
      throw new ValidationProblemException([
        {
          pointer: '/threadId',
          parameter: null,
          code: 'INVALID',
          detail: "threadId must be the session's ID.",
        },
      ]);
    }
    const session = await this.load(organizationId, projectId, sessionId, true);
    if (session.status === 'ended') {
      throw new SessionEndedError(sessionId);
    }
    const now = new Date();
    if (this.mapper.running(session, now)) {
      throw new SessionBusyError(sessionId);
    }
    const history = await this.messages.history(sessionId);
    const added = newMessages(
      history,
      input.messages,
      this.access.principal().sub,
    );
    if (added.length === 0) {
      throw new ValidationProblemException([
        {
          pointer: '/messages',
          parameter: null,
          code: 'INVALID',
          detail:
            'A run needs a new user message, or a tool message answering one of the agent’s calls.',
        },
      ]);
    }
    await this.messages.append(sessionId, added, now);
    session.runningSince = now;
    session.lastActivityAt = now;
    await this.sessions.save(session);
    const rounds = session.councilId
      ? await this.messages.roundsOf(sessionId)
      : [];
    const plans = session.councilId
      ? await this.messages.plansOf(sessionId)
      : [];
    const syntheses = session.councilId
      ? await this.messages.synthesisCount(sessionId)
      : 0;
    return {
      session,
      history: [...history, ...added],
      rounds,
      plans,
      syntheses,
    };
  }

  /**
   * Keeps what the run produced, marks the members it brought into the
   * conversation, and releases the run lock.
   */
  @Transactional()
  async finishRun(
    sessionId: string,
    produced: readonly SessionHistoryMessage[],
    {
      invited = new Set(),
      rounds = [],
      mode = null,
      plans = [],
      syntheses = [],
    }: RunOutcome = {},
  ): Promise<void> {
    const session = await this.sessions.findOne({
      where: { id: sessionId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!session) {
      return;
    }
    const now = new Date();
    await this.messages.saveRounds(sessionId, rounds);
    const savedPlans = await this.messages.savePlans(sessionId, plans);
    await this.messages.saveSyntheses(sessionId, syntheses);
    await this.messages.append(
      sessionId,
      produced.filter(
        (message) =>
          message.role !== 'assistant' ||
          message.content !== '' ||
          message.toolCalls.length > 0,
      ),
      now,
    );
    if (invited.size > 0) {
      session.members = session.members.map((member) =>
        invited.has(member.agentId) ? { ...member, invited: true } : member,
      );
    }
    if (mode && session.councilId) {
      session.mode = mode;
    }
    session.runningSince = null;
    session.lastActivityAt = now;
    await this.sessions.save(session);
    for (const plan of savedPlans) {
      if (
        plan.status === 'proposed' &&
        session.councilId &&
        session.councilVersionId
      ) {
        await this.events.emit({
          eventType: 'council-plan.proposed',
          aggregateId: session.id,
          aggregateVersion: session.version,
          organizationId: session.organizationId,
          projectId: session.projectId,
          payload: {
            sessionId: session.id,
            councilId: session.councilId,
            councilVersionId: session.councilVersionId,
            planId: plan.id,
            number: plan.number,
            title: plan.title,
            entries: plan.entries.length,
            startedBy: session.startedBy,
          },
        });
      }
    }
    for (const round of rounds) {
      if (
        round.status === 'concluded' &&
        session.councilId &&
        session.councilVersionId
      ) {
        await this.events.emit({
          eventType: 'deliberation-round.concluded',
          aggregateId: session.id,
          aggregateVersion: session.version,
          organizationId: session.organizationId,
          projectId: session.projectId,
          payload: {
            sessionId: session.id,
            councilId: session.councilId,
            councilVersionId: session.councilVersionId,
            roundId: round.id,
            number: round.number,
            question: round.question,
            participants: round.participants,
            conclusion: round.conclusion,
          },
        });
      }
    }
  }

  /**
   * Ends sessions with no run since `before` (`idle`), a batch at a time
   * (`FOR UPDATE SKIP LOCKED`, so instances share the work); a run under
   * way keeps its session, unless it's older than `runStartedBefore` (lost).
   */
  @Transactional()
  async endIdle(
    before: Date,
    runStartedBefore: Date,
    limit = 100,
  ): Promise<number> {
    const idle = await this.sessions
      .createQueryBuilder('session')
      .where('session.status = :status', { status: 'active' })
      .andWhere('session.last_activity_at < :before', { before })
      .andWhere(
        new Brackets((running) =>
          running
            .where('session.running_since IS NULL')
            .orWhere('session.running_since < :runStartedBefore', {
              runStartedBefore,
            }),
        ),
      )
      .orderBy('session.last_activity_at', 'ASC')
      .limit(limit)
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .getMany();
    for (const session of idle) {
      session.runningSince = null;
      await this.markEnded(session, 'idle');
    }
    return idle.length;
  }

  private async markEnded(
    session: SessionEntity,
    reason: SessionEndedReason,
  ): Promise<void> {
    const now = new Date();
    session.status = 'ended';
    session.endedReason = reason;
    session.endedAt = now;
    await this.sessions.save(session);
    await this.events.emit({
      eventType: 'session.ended',
      aggregateId: session.id,
      aggregateVersion: session.version,
      organizationId: session.organizationId,
      projectId: session.projectId,
      payload: {
        sessionId: session.id,
        agentId: session.agentId,
        agentVersionId: session.agentVersionId,
        startedBy: session.startedBy,
        reason,
        ...(session.meetingId ? { meetingId: session.meetingId } : {}),
      },
    });
  }

  /** The caller's session in the project; 404 for anyone else's. */
  private async load(
    organizationId: string,
    projectId: string,
    sessionId: string,
    lock = false,
  ): Promise<SessionEntity> {
    const sub = this.access.principal().sub;
    const query = this.sessions
      .createQueryBuilder('session')
      .where('session.id = :sessionId', { sessionId })
      .andWhere('session.organization_id = :organizationId', {
        organizationId,
      })
      .andWhere('session.project_id = :projectId', { projectId })
      .andWhere(
        new Brackets((who) =>
          who
            .where('session.started_by = :sub', { sub })
            .orWhere('session.people @> :person::jsonb', {
              person: JSON.stringify([{ userId: sub }]),
            }),
        ),
      );
    if (lock) {
      query.setLock('pessimistic_write');
    }
    const session = await query.getOne();
    if (!session) {
      throw new NotFoundException(`Session ${sessionId} not found`);
    }
    return session;
  }

  /** A meeting's session of the organization, for Synaxis; 404 for any other. */
  private async loadMeeting(
    organizationId: string,
    sessionId: string,
    lock = false,
  ): Promise<SessionEntity> {
    const session = await this.sessions.findOne({
      where: { id: sessionId, organizationId, meetingId: Not(IsNull()) },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!session) {
      throw new NotFoundException(`Session ${sessionId} not found`);
    }
    return session;
  }

  /**
   * Who calls an agent by its route: a service account or a person, with
   * their own token (not a task's or a session's).
   */
  private caller(): string {
    const principal = this.access.principal();
    if (
      (principal.subType !== 'user' &&
        principal.subType !== 'service_account') ||
      principal.sessionId ||
      principal.taskId
    ) {
      throw new ForbiddenException(
        'Agents are called with your own token, not a task’s or a session’s.',
      );
    }
    return principal.sub;
  }

  /** Sessions are for people, with their own token (not a session's). */
  private person(): string {
    const principal = this.access.principal();
    if (principal.subType !== 'user' || principal.sessionId) {
      throw new ForbiddenException(
        'Sessions are started by people, with their own token.',
      );
    }
    return principal.sub;
  }
}

/**
 * The input's messages the session doesn't have yet (by ID): the person's,
 * and tool messages answering one of the agent's calls (with its tool's
 * name). Anything else (the agent's own messages, system messages) is the
 * frontend's copy and is ignored.
 */
export function newMessages(
  history: readonly SessionHistoryMessage[],
  input: readonly ApiTypes.AguiMessage[],
  userId: string | null = null,
): SessionHistoryMessage[] {
  const known = new Set(history.map((message) => message.messageId));
  const calls = new Map<string, string>();
  for (const message of history) {
    for (const call of message.toolCalls) {
      calls.set(call.id, call.name);
    }
  }
  const answered = new Set(
    history
      .filter((message) => message.role === 'tool')
      .map((message) => message.toolCallId),
  );
  const added: SessionHistoryMessage[] = [];
  for (const message of input) {
    if (known.has(message.id)) {
      continue;
    }
    if (message.role === 'user') {
      known.add(message.id);
      added.push({
        messageId: message.id,
        role: 'user',
        content: message.content ?? '',
        toolCalls: [],
        toolCallId: null,
        toolName: null,
        author: { kind: 'user', agentId: null, agentVersionId: null, userId },
      });
    } else if (
      message.role === 'tool' &&
      message.toolCallId &&
      calls.has(message.toolCallId) &&
      !answered.has(message.toolCallId)
    ) {
      known.add(message.id);
      answered.add(message.toolCallId);
      added.push({
        messageId: message.id,
        role: 'tool',
        content: message.content ?? '',
        toolCalls: [],
        toolCallId: message.toolCallId,
        toolName: calls.get(message.toolCallId) ?? null,
        // The frontend's answer, for the person.
        author: { kind: 'user', agentId: null, agentVersionId: null, userId },
      });
    }
  }
  return added;
}

/** Each person once, by `sub` (the last name given wins). */
function uniquePeople(
  people: readonly ApiTypes.SessionPerson[],
): ApiTypes.SessionPerson[] {
  return [
    ...new Map(
      people.map((person) => [
        person.userId,
        { userId: person.userId, name: person.name },
      ]),
    ).values(),
  ];
}
