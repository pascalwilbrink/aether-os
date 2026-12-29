import { Injectable } from '@nestjs/common';

import type { ApiTypes, SynaxisEventPayloads } from '@synaxis/core';

import type {
  BotEntity,
  MeetingChannelEntity,
  MeetingEntity,
  MeetingParticipantEntity,
} from './entities/index.js';

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

/** Meetings to their API shape and their events' payloads. */
@Injectable()
export class MeetingMapper {
  toResponse(entity: MeetingEntity): ApiTypes.Meeting {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      projectId: entity.projectId,
      departmentId: entity.departmentId,
      teamId: entity.teamId,
      title: entity.title,
      description: entity.description,
      purpose: entity.purpose,
      status: entity.status,
      scheduledStart: iso(entity.scheduledStart),
      scheduledEnd: iso(entity.scheduledEnd),
      timeZone: entity.timeZone,
      startedAt: iso(entity.startedAt),
      endedAt: iso(entity.endedAt),
      organizerId: entity.organizerId,
      agenda: entity.agenda,
      context: entity.context,
      retention: entity.retention,
      participants: [...entity.participants]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((participant) => this.participant(participant)),
      channels: [...entity.channels]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((channel) => this.channel(channel)),
      bots: [...(entity.bots ?? [])]
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            b.id.localeCompare(a.id),
        )
        .map((bot) => this.bot(bot)),
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      version: entity.version,
    };
  }

  participant(entity: MeetingParticipantEntity): ApiTypes.Participant {
    return {
      id: entity.id,
      kind: entity.kind,
      personId: entity.personId,
      subject: entity.subject,
      displayName: entity.displayName,
      email: entity.email,
      agentId: entity.agentId,
      councilId: entity.councilId,
      role: entity.role,
      status: entity.status,
      firstJoinedAt: iso(entity.firstJoinedAt),
      lastLeftAt: iso(entity.lastLeftAt),
    };
  }

  channel(entity: MeetingChannelEntity): ApiTypes.Channel {
    return {
      id: entity.id,
      medium: entity.medium,
      status: entity.status,
      url: entity.url,
      platform: entity.platform,
      sessionId: entity.sessionId,
      councilVersionId: entity.councilVersionId,
      roomName: entity.roomName,
      startedAt: iso(entity.startedAt),
      endedAt: iso(entity.endedAt),
    };
  }

  bot(entity: BotEntity): ApiTypes.Bot {
    return {
      id: entity.id,
      meetingId: entity.meetingId,
      channelId: entity.channelId,
      purpose: entity.purpose,
      capabilities: entity.capabilities,
      displayName: entity.displayName,
      provider: entity.provider,
      status: entity.status,
      failure: entity.failure,
      statusSince: entity.statusSince.toISOString(),
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      version: entity.version,
    };
  }

  /** IDs, states and counts: never guests' names or addresses. */
  toPayload(entity: MeetingEntity): SynaxisEventPayloads['meeting.created'] {
    return {
      meetingId: entity.id,
      projectId: entity.projectId,
      departmentId: entity.departmentId,
      teamId: entity.teamId,
      title: entity.title,
      status: entity.status,
      scheduledStart: iso(entity.scheduledStart),
      scheduledEnd: iso(entity.scheduledEnd),
      startedAt: iso(entity.startedAt),
      endedAt: iso(entity.endedAt),
      retention: entity.retention,
      participants: entity.participants.filter((p) => p.status !== 'removed')
        .length,
      channels: entity.channels.length,
    };
  }

  participantPayload(
    meeting: MeetingEntity,
    entity: MeetingParticipantEntity,
  ): SynaxisEventPayloads['meeting.participant-added'] {
    return {
      meetingId: meeting.id,
      participantId: entity.id,
      kind: entity.kind,
      role: entity.role,
      personId: entity.personId,
      subject: entity.subject,
      agentId: entity.agentId,
      councilId: entity.councilId,
    };
  }
}
