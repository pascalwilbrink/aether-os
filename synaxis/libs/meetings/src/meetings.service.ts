import {
  Injectable,
  NotFoundException,
  PreconditionFailedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isDeepStrictEqual } from 'node:util';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  assertIfMatch,
  cursorBinding,
  decodeCursor,
  encodeCursor,
  isUniqueViolation,
  SynaxisEvents,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
} from '@synaxis/core';

import {
  callLink,
  isClosed,
  nextStatus,
  withinRetention,
} from './domain/index.js';
import {
  MeetingChannelEntity,
  MeetingEntity,
  MeetingParticipantEntity,
} from './entities/index.js';
import { MeetingAccess } from './meeting-access.service.js';
import { MeetingChangesService } from './meeting-changes.service.js';
import { MeetingChannelRuntime } from './meeting-channel-runtime.js';
import { type ConversationPerson } from './meeting-conversations.js';
import { roomNameOf } from './meeting-rooms.js';
import { ROOM_TRANSCRIPT_GRACE_MS } from './room-transcriber.js';
import { contentFields, contentProblems } from './meeting-content.js';
import {
  MeetingChannelInvalidError,
  MeetingClosedError,
  MeetingConversationInvalidError,
  MeetingExternalNotAllowedError,
  MeetingInvalidTransitionError,
  MeetingLimitError,
  MeetingParticipantInvalidError,
  MeetingRetentionExceededError,
} from './meeting.errors.js';
import { MeetingMapper } from './meeting.mapper.js';
import { MeetingSettingsService } from './meeting-settings.service.js';

type Meeting = ApiTypes.Meeting;

/** Participants a meeting has at most (removed ones not counted). */
export const MAX_PARTICIPANTS = 200;
/** Channels a meeting has at most. */
export const MAX_CHANNELS = 5;
/** The brief a meeting's conversation gives its agents, at most. */
const MAX_BRIEF = 20_000;

const RELATIONS = {
  participants: true,
  channels: true,
  bots: true,
} as const;

export interface ListMeetingsQuery {
  projectId?: string;
  status?: ApiTypes.MeetingStatus;
  from?: string;
  to?: string;
  limit: number;
  cursor?: string | null;
}

/**
 * Meetings (docs/synaxis.md, The meeting): a project's or the
 * organization's, their participants and channels, and their lifecycle.
 * Every change grows the meeting's version, is announced on
 * `synaxis.events` and written to the meeting's stream, in one transaction.
 */
@Injectable()
export class MeetingsService {
  constructor(
    @InjectRepository(MeetingEntity)
    private readonly meetings: Repository<MeetingEntity>,
    private readonly settings: MeetingSettingsService,
    private readonly access: MeetingAccess,
    private readonly changes: MeetingChangesService,
    private readonly events: SynaxisEvents,
    private readonly mapper: MeetingMapper,
    private readonly runtime: MeetingChannelRuntime,
  ) {}

  /** Soonest first by schedule (or creation), keyset-paginated. */
  async list(
    organizationId: string,
    query: ListMeetingsQuery,
  ): Promise<Page<Meeting>> {
    const projectId = query.projectId ?? null;
    this.access.assertCan(projectId, 'read');
    const scopeId = projectId ?? organizationId;
    const binding = cursorBinding({
      sort: 'sortAt',
      direction: 'ASC',
      filters: {
        organizationId,
        scopeId,
        status: query.status ?? null,
        from: query.from ?? null,
        to: query.to ?? null,
      },
    });
    const builder = this.meetings
      .createQueryBuilder('m')
      .where('m.organization_id = :organizationId', { organizationId })
      .andWhere('m.scope_id = :scopeId', { scopeId });
    if (query.status) {
      builder.andWhere('m.status = :status', { status: query.status });
    }
    if (query.from) {
      builder.andWhere('m.sort_at >= :from', { from: new Date(query.from) });
    }
    if (query.to) {
      builder.andWhere('m.sort_at < :to', { to: new Date(query.to) });
    }
    if (query.cursor) {
      const position = decodeCursor(query.cursor, binding);
      builder.andWhere('(m.sort_at, m.id) > (:key, :id)', {
        key: position.key,
        id: position.id,
      });
    }
    const rows = await builder
      .orderBy('m.sort_at', 'ASC')
      .addOrderBy('m.id', 'ASC')
      .take(query.limit + 1)
      .getMany();
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    const withParts = await this.withParts(items);
    return {
      items: withParts.map((entity) => this.mapper.toResponse(entity)),
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor({ key: last.sortAt, id: last.id }, binding)
          : null,
    };
  }

  async get(organizationId: string, meetingId: string): Promise<Meeting> {
    const entity = await this.find(organizationId, meetingId);
    this.access.assertCanOnMeeting(entity, 'read');
    return this.mapper.toResponse(entity);
  }

  /**
   * The meeting whole, once the caller may read it (or change it, and its
   * organization and project accept writes): for its bots and media.
   */
  async readable(
    organizationId: string,
    meetingId: string,
    kind: 'read' | 'write' = 'read',
  ): Promise<MeetingEntity> {
    const entity = await this.find(organizationId, meetingId);
    this.access.assertCanOnMeeting(entity, kind);
    if (kind === 'write') await this.access.assertAcceptsWrites(entity);
    return entity;
  }

  /** The meeting whole, without a caller: for the bots' dispatcher and events. */
  async load(meetingId: string): Promise<MeetingEntity | null> {
    return this.meetings.findOne({
      where: { id: meetingId },
      relations: RELATIONS,
    });
  }

  /**
   * Writes the meeting as it is now to its stream (a bot, a recording or a
   * transcript changed it), in the caller's transaction; its version stays.
   */
  async recordChange(meetingId: string): Promise<void> {
    const entity = await this.load(meetingId);
    if (entity) await this.changes.record(this.mapper.toResponse(entity));
  }

  /** 404 unless the caller may read it; for its stream. */
  async assertReadable(organizationId: string, meetingId: string) {
    await this.get(organizationId, meetingId);
  }

  @Transactional()
  async create(
    organizationId: string,
    request: ApiTypes.MeetingRequest,
    idempotencyKey: string | undefined,
  ): Promise<{ meeting: Meeting; created: boolean }> {
    const projectId = request.projectId ?? null;
    this.access.assertCan(projectId, 'write');
    if (idempotencyKey) {
      const earlier = await this.meetings.findOne({
        where: { organizationId, idempotencyKey },
        relations: RELATIONS,
      });
      if (earlier) {
        this.access.assertCanOnMeeting(earlier, 'read');
        return { meeting: this.mapper.toResponse(earlier), created: false };
      }
    }
    const departmentId = projectId ? null : (request.departmentId ?? null);
    const teamId = projectId ? null : (request.teamId ?? null);
    const problems = contentProblems(request);
    if (projectId && (request.departmentId || request.teamId)) {
      problems.push({
        pointer: request.departmentId ? '/departmentId' : '/teamId',
        parameter: null,
        code: 'INVALID',
        detail:
          "A project's meeting belongs to the project: no department or team.",
      });
    }
    if (problems.length > 0) throw new ValidationProblemException(problems);
    await this.access.assertAcceptsWrites({ organizationId, projectId });
    await this.access.assertOwners(organizationId, { departmentId, teamId });
    const settings = await this.settings.get(organizationId);
    const retention = request.retention ?? settings.maxRetention;
    this.assertRetention(retention, settings.maxRetention);

    const now = new Date();
    const subject = this.access.subject();
    const content = contentFields({ ...request, retention });
    const entity: MeetingEntity = {
      id: uuidv7(),
      organizationId,
      projectId,
      scopeId: projectId ?? organizationId,
      departmentId,
      teamId,
      ...content,
      status: 'scheduled',
      sortAt: content.scheduledStart ?? now,
      startedAt: null,
      endedAt: null,
      organizerId: subject,
      idempotencyKey: idempotencyKey ?? null,
      participants: [],
      channels: [],
      bots: [],
      createdBy: subject,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    for (const participant of request.participants ?? []) {
      entity.participants.push(
        await this.participant(entity, participant, settings),
      );
    }
    for (const channel of request.channels ?? []) {
      entity.channels.push(this.channel(entity, channel));
    }
    try {
      await this.meetings.save(entity);
    } catch (error) {
      if (idempotencyKey && isUniqueViolation(error)) {
        // Another request with the key won the race: its meeting is the answer.
        throw new PreconditionFailedException(
          'A meeting with this Idempotency-Key is being created; retry.',
        );
      }
      throw error;
    }
    const meeting = await this.announce(entity, 'meeting.created');
    for (const participant of entity.participants) {
      await this.announceParticipant(
        entity,
        participant,
        'meeting.participant-added',
      );
    }
    return { meeting, created: true };
  }

  @Transactional()
  async update(
    organizationId: string,
    meetingId: string,
    request: ApiTypes.MeetingUpdate,
  ): Promise<Meeting> {
    const entity = await this.lockOpen(organizationId, meetingId);
    const problems = contentProblems(request);
    if (problems.length > 0) throw new ValidationProblemException(problems);
    const content = contentFields(request);
    if (
      Object.entries(content).every(([field, value]) =>
        isDeepStrictEqual(entity[field as keyof typeof content], value),
      )
    ) {
      return this.mapper.toResponse(entity);
    }
    if (content.retention !== entity.retention) {
      const settings = await this.settings.get(organizationId);
      this.assertRetention(content.retention, settings.maxRetention);
    }
    Object.assign(entity, content, {
      sortAt: content.scheduledStart ?? entity.createdAt,
    });
    return this.save(entity, 'meeting.changed');
  }

  @Transactional()
  async transition(
    organizationId: string,
    meetingId: string,
    action: ApiTypes.MeetingTransitionRequest['action'],
  ): Promise<Meeting> {
    const entity = await this.lock(organizationId, meetingId);
    const status = nextStatus(entity.status, action);
    if (!status) {
      throw new MeetingInvalidTransitionError(entity.status, action);
    }
    const now = new Date();
    entity.status = status;
    if (status === 'live') {
      entity.startedAt = now;
      for (const channel of entity.channels) {
        if (channel.status === 'pending') {
          if (channel.medium === 'aether_text') {
            await this.openConversation(entity, channel);
          }
          if (channel.medium === 'aether_room') {
            await this.openRoom(entity, channel);
          }
          Object.assign(channel, { status: 'live', startedAt: now });
        }
      }
    } else {
      entity.endedAt = status === 'ended' ? now : null;
      for (const channel of entity.channels) {
        if (channel.status === 'pending' || channel.status === 'live') {
          Object.assign(channel, { status: 'ended', endedAt: now });
          if (channel.sessionId) channel.collectAfter = now;
          if (channel.roomName) {
            await this.runtime.rooms.close(channel.roomName);
          }
          if (channel.transcriptionId) {
            // Echo is told to stop at once; its last batch is waited for.
            channel.transcribeAfter = now;
            channel.collectAfter = new Date(
              now.getTime() + ROOM_TRANSCRIPT_GRACE_MS,
            );
          }
        }
      }
    }
    return this.save(
      entity,
      status === 'live'
        ? 'meeting.started'
        : status === 'ended'
          ? 'meeting.ended'
          : 'meeting.cancelled',
    );
  }

  @Transactional()
  async addParticipant(
    organizationId: string,
    meetingId: string,
    request: ApiTypes.ParticipantRequest,
  ): Promise<Meeting> {
    const entity = await this.lockOpen(organizationId, meetingId);
    const settings = await this.settings.get(organizationId);
    const participant = await this.participant(entity, request, settings);
    const removed = entity.participants.find(
      (p) => p.status === 'removed' && sameParticipant(p, participant),
    );
    if (removed) {
      Object.assign(removed, {
        role: participant.role,
        status: 'invited',
        displayName: participant.displayName,
        email: participant.email,
        subject: participant.subject,
      });
    } else {
      entity.participants.push(participant);
    }
    await this.syncPeople(entity);
    const meeting = await this.save(entity, 'meeting.changed');
    await this.announceParticipant(
      entity,
      removed ?? participant,
      'meeting.participant-added',
    );
    return meeting;
  }

  @Transactional()
  async updateParticipant(
    organizationId: string,
    meetingId: string,
    participantId: string,
    request: ApiTypes.ParticipantUpdate,
  ): Promise<Meeting> {
    const entity = await this.lockOpen(organizationId, meetingId);
    const participant = this.findParticipant(entity, participantId);
    if (request.role === 'organizer' && participant.role !== 'organizer') {
      throw new MeetingParticipantInvalidError(
        'A meeting has one organizer, who is set when it is created.',
      );
    }
    if (participant.role === 'organizer' && request.role !== 'organizer') {
      throw new MeetingParticipantInvalidError(
        "The organizer's role doesn't change.",
      );
    }
    if (
      participant.role === request.role &&
      participant.status === request.status
    ) {
      return this.mapper.toResponse(entity);
    }
    Object.assign(participant, { role: request.role, status: request.status });
    await this.syncPeople(entity);
    return this.save(entity, 'meeting.changed');
  }

  @Transactional()
  async removeParticipant(
    organizationId: string,
    meetingId: string,
    participantId: string,
  ): Promise<Meeting> {
    const entity = await this.lockOpen(organizationId, meetingId);
    const participant = this.findParticipant(entity, participantId);
    if (participant.role === 'organizer') {
      throw new MeetingParticipantInvalidError(
        "The organizer can't be removed.",
      );
    }
    participant.status = 'removed';
    await this.syncPeople(entity);
    const meeting = await this.save(entity, 'meeting.changed');
    await this.announceParticipant(
      entity,
      participant,
      'meeting.participant-removed',
    );
    return meeting;
  }

  @Transactional()
  async addChannel(
    organizationId: string,
    meetingId: string,
    request: ApiTypes.ChannelRequest,
  ): Promise<Meeting> {
    const entity = await this.lockOpen(organizationId, meetingId);
    const channel = this.channel(entity, request);
    if (channel.medium === 'aether_text' && channel.status === 'live') {
      await this.openConversation(entity, channel);
    }
    if (channel.medium === 'aether_room' && channel.status === 'live') {
      await this.openRoom(entity, channel);
    }
    entity.channels.push(channel);
    return this.save(entity, 'meeting.changed');
  }

  @Transactional()
  async removeChannel(
    organizationId: string,
    meetingId: string,
    channelId: string,
  ): Promise<Meeting> {
    const entity = await this.lockOpen(organizationId, meetingId);
    const index = entity.channels.findIndex((c) => c.id === channelId);
    if (index < 0) {
      throw new NotFoundException(`Channel ${channelId} not found`);
    }
    if (entity.channels[index].sessionId) {
      throw new MeetingChannelInvalidError(
        "A conversation that has started stays until the meeting ends: it becomes the meeting's transcript.",
      );
    }
    const [removed] = entity.channels.splice(index, 1);
    if (removed.roomName) await this.runtime.rooms.close(removed.roomName);
    return this.save(entity, 'meeting.changed');
  }

  private async find(
    organizationId: string,
    meetingId: string,
    lock = false,
  ): Promise<MeetingEntity> {
    // Locked alone (Postgres refuses FOR UPDATE beside outer joins), then read whole.
    if (lock) {
      const locked = await this.meetings.findOne({
        where: { id: meetingId, organizationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked)
        throw new NotFoundException(`Meeting ${meetingId} not found`);
    }
    const entity = await this.meetings.findOne({
      where: { id: meetingId, organizationId },
      relations: RELATIONS,
    });
    if (!entity) throw new NotFoundException(`Meeting ${meetingId} not found`);
    return entity;
  }

  /** Locked, with write permission, at the version `If-Match` asks for. */
  private async lock(
    organizationId: string,
    meetingId: string,
  ): Promise<MeetingEntity> {
    const entity = await this.find(organizationId, meetingId, true);
    this.access.assertCanOnMeeting(entity, 'write');
    await this.access.assertAcceptsWrites(entity);
    assertIfMatch(entity.version, `Meeting ${entity.id}`);
    return entity;
  }

  /** `lock`, refusing a meeting that has ended or was cancelled. */
  private async lockOpen(
    organizationId: string,
    meetingId: string,
  ): Promise<MeetingEntity> {
    const entity = await this.lock(organizationId, meetingId);
    if (isClosed(entity.status)) throw new MeetingClosedError(entity.id);
    return entity;
  }

  private findParticipant(
    entity: MeetingEntity,
    participantId: string,
  ): MeetingParticipantEntity {
    const participant = entity.participants.find(
      (p) => p.id === participantId && p.status !== 'removed',
    );
    if (!participant) {
      throw new NotFoundException(`Participant ${participantId} not found`);
    }
    return participant;
  }

  /**
   * A new participant, checked: a person of the organization (from Polis),
   * a guest when the settings allow them, an agent or a council named by
   * ID, each once; at most one council and `MAX_PARTICIPANTS`.
   */
  private async participant(
    meeting: MeetingEntity,
    request: ApiTypes.ParticipantRequest,
    settings: ApiTypes.MeetingSettings,
  ): Promise<MeetingParticipantEntity> {
    const active = meeting.participants.filter((p) => p.status !== 'removed');
    if (active.length >= MAX_PARTICIPANTS) {
      throw new MeetingLimitError('participants', MAX_PARTICIPANTS);
    }
    const base = {
      id: uuidv7(),
      meetingId: meeting.id,
      kind: request.kind,
      personId: null,
      subject: null,
      email: null,
      agentId: null,
      councilId: null,
      role: request.role ?? 'attendee',
      status: 'invited' as const,
      firstJoinedAt: null,
      lastLeftAt: null,
    };
    let participant: MeetingParticipantEntity;
    switch (request.kind) {
      case 'person': {
        if (!request.personId) {
          throw new MeetingParticipantInvalidError('A person needs personId.');
        }
        const person = await this.access.person(
          meeting.organizationId,
          request.personId,
        );
        if (!person) {
          throw new MeetingParticipantInvalidError(
            `Person ${request.personId} isn't one of the organization's.`,
          );
        }
        participant = {
          ...base,
          personId: person.id,
          subject: person.userId,
          displayName: person.name,
          email: person.email,
        };
        break;
      }
      case 'guest': {
        if (!settings.externalParticipants) {
          throw new MeetingExternalNotAllowedError();
        }
        if (!request.displayName) {
          throw new MeetingParticipantInvalidError(
            'A guest needs a displayName.',
          );
        }
        participant = {
          ...base,
          displayName: request.displayName,
          email: request.email?.toLowerCase() ?? null,
        };
        break;
      }
      case 'agent':
      case 'council': {
        const id =
          request.kind === 'agent' ? request.agentId : request.councilId;
        if (!id || !request.displayName) {
          throw new MeetingParticipantInvalidError(
            `An ${request.kind === 'agent' ? 'agent needs agentId' : 'council needs councilId'} and a displayName.`,
          );
        }
        if (
          request.kind === 'council' &&
          active.some((p) => p.kind === 'council')
        ) {
          throw new MeetingParticipantInvalidError(
            'A meeting has at most one council.',
          );
        }
        participant = {
          ...base,
          displayName: request.displayName,
          ...(request.kind === 'agent' ? { agentId: id } : { councilId: id }),
        };
        break;
      }
    }
    if (active.some((p) => sameParticipant(p, participant))) {
      throw new MeetingParticipantInvalidError(
        `${participant.displayName} takes part already.`,
      );
    }
    return participant;
  }

  /** A new channel: a call's `https` link, its platform read from it, once each. */
  private channel(
    meeting: MeetingEntity,
    request: ApiTypes.ChannelRequest,
  ): MeetingChannelEntity {
    if (meeting.channels.length >= MAX_CHANNELS) {
      throw new MeetingLimitError('channels', MAX_CHANNELS);
    }
    const live = meeting.status === 'live';
    const base = {
      id: uuidv7(),
      meetingId: meeting.id,
      medium: request.medium,
      status: live ? ('live' as const) : ('pending' as const),
      sessionId: null,
      startedBy: null,
      councilVersionId: null,
      roomName: null,
      transcriptionId: null,
      transcribeAfter: null,
      transcribeAttempts: 0,
      collectedAt: null,
      collectAttempts: 0,
      collectAfter: null,
      startedAt: live ? new Date() : null,
      endedAt: null,
    };
    if (request.medium === 'aether_text') {
      if (request.url) {
        throw new MeetingChannelInvalidError(
          'A conversation with agents has no link.',
        );
      }
      if (!meeting.projectId) {
        throw new MeetingChannelInvalidError(
          "Agents work in a project: only a project's meeting has a conversation with them.",
        );
      }
      if (!this.runtime.conversations.available) {
        throw new MeetingChannelInvalidError(
          "Conversations with agents aren't available here.",
        );
      }
      if (meeting.channels.some((c) => c.medium === 'aether_text')) {
        throw new MeetingChannelInvalidError(
          'The meeting has a conversation already.',
        );
      }
      return { ...base, url: null, platform: null };
    }
    if (request.medium === 'aether_room') {
      if (request.url) {
        throw new MeetingChannelInvalidError('A room has no link.');
      }
      if (!this.runtime.rooms.available) {
        throw new MeetingChannelInvalidError("Rooms aren't available here.");
      }
      if (meeting.channels.some((c) => c.medium === 'aether_room')) {
        throw new MeetingChannelInvalidError('The meeting has a room already.');
      }
      return { ...base, url: null, platform: null };
    }
    const link = request.url ? callLink(request.url) : null;
    if (!link) {
      throw new MeetingChannelInvalidError(
        "A call's link is an https URL without credentials in it.",
      );
    }
    if (meeting.channels.some((c) => c.url === link.url)) {
      throw new MeetingChannelInvalidError(
        'The meeting has this call already.',
      );
    }
    return { ...base, url: link.url, platform: link.platform };
  }

  /**
   * Opens an `aether_text` channel's conversation (../../../../docs/synaxis.md,
   * Agent meetings on Hephaestus): a session with the meeting's council, or
   * else its one agent, started by the caller and used by its people.
   */
  private async openConversation(
    meeting: MeetingEntity,
    channel: MeetingChannelEntity,
  ): Promise<void> {
    if (!this.access.isPerson()) {
      throw new MeetingConversationInvalidError(
        'A conversation with agents is started by a person, with their own token.',
      );
    }
    const active = meeting.participants.filter((p) => p.status !== 'removed');
    const council = active.find((p) => p.kind === 'council');
    const agents = active.filter((p) => p.kind === 'agent');
    if (!council && agents.length !== 1) {
      throw new MeetingConversationInvalidError(
        "A conversation with agents needs the meeting's council, or exactly one agent, among its participants.",
      );
    }
    const startedBy = this.access.subject();
    const session = await this.runtime.conversations.open(
      meeting.organizationId,
      {
        projectId: meeting.projectId as string,
        meetingId: meeting.id,
        ...(council
          ? { councilId: council.councilId as string }
          : { agentId: agents[0].agentId as string }),
        startedBy,
        people: peopleOf(meeting, startedBy),
        title: meeting.title.slice(0, 200),
        brief: briefOf(meeting),
      },
    );
    Object.assign(channel, {
      sessionId: session.sessionId,
      startedBy,
      councilVersionId: session.councilVersionId,
    });
  }

  /** Opens an `aether_room` channel's room on the provider. */
  private async openRoom(
    meeting: MeetingEntity,
    channel: MeetingChannelEntity,
  ): Promise<void> {
    const roomName = roomNameOf(channel.id);
    try {
      await this.runtime.rooms.open(roomName, {
        organizationId: meeting.organizationId,
        meetingId: meeting.id,
        channelId: channel.id,
      });
    } catch (error) {
      throw new ServiceUnavailableException(
        `The room couldn't be opened: ${(error as Error).message}`,
      );
    }
    channel.roomName = roomName;
  }

  /** Gives a live conversation the meeting's people as they are now. */
  private async syncPeople(meeting: MeetingEntity): Promise<void> {
    if (meeting.status !== 'live') return;
    for (const channel of meeting.channels) {
      if (channel.sessionId && channel.status === 'live') {
        await this.runtime.conversations.setPeople(
          meeting.organizationId,
          channel.sessionId,
          peopleOf(meeting, channel.startedBy),
        );
      }
    }
  }

  private assertRetention(
    wanted: ApiTypes.Retention,
    allowed: ApiTypes.Retention,
  ): void {
    if (!withinRetention(wanted, allowed)) {
      throw new MeetingRetentionExceededError(wanted, allowed);
    }
  }

  private async save(
    entity: MeetingEntity,
    eventType:
      | 'meeting.changed'
      | 'meeting.started'
      | 'meeting.ended'
      | 'meeting.cancelled',
  ): Promise<Meeting> {
    entity.updatedAt = new Date();
    entity.version += 1;
    await this.meetings.save(entity);
    return this.announce(entity, eventType);
  }

  /** The event and the stream's change, in the change's transaction. */
  private async announce(
    entity: MeetingEntity,
    eventType:
      | 'meeting.created'
      | 'meeting.changed'
      | 'meeting.started'
      | 'meeting.ended'
      | 'meeting.cancelled',
  ): Promise<Meeting> {
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: this.mapper.toPayload(entity),
    });
    const meeting = this.mapper.toResponse(entity);
    await this.changes.record(meeting);
    return meeting;
  }

  private async announceParticipant(
    entity: MeetingEntity,
    participant: MeetingParticipantEntity,
    eventType: 'meeting.participant-added' | 'meeting.participant-removed',
  ): Promise<void> {
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      payload: this.mapper.participantPayload(entity, participant),
    });
  }

  /** The participants and channels of a page's meetings, in one query. */
  private async withParts(items: MeetingEntity[]): Promise<MeetingEntity[]> {
    if (items.length === 0) return [];
    const full = await this.meetings.find({
      where: items.map((item) => ({ id: item.id })),
      relations: RELATIONS,
    });
    const byId = new Map(full.map((entity) => [entity.id, entity]));
    return items.map((item) => byId.get(item.id) ?? item);
  }
}

function sameParticipant(
  a: MeetingParticipantEntity,
  b: MeetingParticipantEntity,
): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'person':
      return a.personId === b.personId;
    case 'agent':
      return a.agentId === b.agentId;
    case 'council':
      return a.councilId === b.councilId;
    case 'guest':
      return a.email !== null && a.email === b.email;
  }
}

/**
 * The people of a meeting's conversation: its persons linked to users, not
 * removed, and whoever started it.
 */
function peopleOf(
  meeting: MeetingEntity,
  startedBy: string | null,
): ConversationPerson[] {
  const people = meeting.participants
    .filter((p) => p.kind === 'person' && p.status !== 'removed' && p.subject)
    .map((p) => ({ userId: p.subject as string, name: p.displayName }));
  if (startedBy && !people.some((p) => p.userId === startedBy)) {
    people.unshift({ userId: startedBy, name: 'The organizer' });
  }
  return people;
}

/** What a meeting's agents are told it's about: its title, purpose, description and agenda. */
export function briefOf(meeting: {
  title: string;
  purpose: string | null;
  description: string | null;
  agenda: { title: string; notes?: string | null; minutes?: number | null }[];
}): string {
  const lines = [`Meeting: ${meeting.title}`];
  if (meeting.purpose) lines.push('', `Purpose: ${meeting.purpose}`);
  if (meeting.description) lines.push('', meeting.description);
  if (meeting.agenda.length > 0) {
    lines.push('', 'Agenda:');
    for (const item of meeting.agenda) {
      lines.push(
        `- ${item.title}${item.minutes ? ` (${item.minutes} minutes)` : ''}${item.notes ? `: ${item.notes}` : ''}`,
      );
    }
  }
  return lines.join('\n').slice(0, MAX_BRIEF);
}
