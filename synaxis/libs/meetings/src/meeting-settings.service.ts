import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  assertIfMatch,
  SynaxisEvents,
  Transactional,
  type ApiTypes,
} from '@synaxis/core';

import { MeetingSettingsEntity } from './entities/index.js';
import { MeetingAccess } from './meeting-access.service.js';

/** An organization's settings until it changes them (docs/synaxis.md). */
export const DEFAULT_MEETING_SETTINGS = {
  maxRetention: 'transcript',
  externalParticipants: false,
  botName: 'Aether-os notes',
} as const;

type Settings = ApiTypes.MeetingSettings;

/**
 * The organization's meeting settings: what a meeting may keep at most,
 * whether guests from outside it may take part, and the bot's name. Read by
 * anyone in it, changed by owners and admins (`org:meeting:settings`).
 */
@Injectable()
export class MeetingSettingsService {
  constructor(
    @InjectRepository(MeetingSettingsEntity)
    private readonly settings: Repository<MeetingSettingsEntity>,
    private readonly access: MeetingAccess,
    private readonly events: SynaxisEvents,
  ) {}

  async get(organizationId: string): Promise<Settings> {
    const entity = await this.settings.findOneBy({ organizationId });
    return this.toResponse(organizationId, entity);
  }

  @Transactional()
  async update(
    organizationId: string,
    request: ApiTypes.MeetingSettingsRequest,
  ): Promise<Settings> {
    await this.access.assertAcceptsWrites({ organizationId, projectId: null });
    const entity = await this.settings.findOne({
      where: { organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    const version = entity?.version ?? 0;
    assertIfMatch(version, 'The meeting settings');
    const current = this.toResponse(organizationId, entity);
    if (
      current.maxRetention === request.maxRetention &&
      current.externalParticipants === request.externalParticipants &&
      current.botName === request.botName
    ) {
      return current;
    }
    const next: MeetingSettingsEntity = {
      organizationId,
      maxRetention: request.maxRetention,
      externalParticipants: request.externalParticipants,
      botName: request.botName,
      updatedAt: new Date(),
      version: version + 1,
    };
    await this.settings.save(next);
    await this.events.emit({
      eventType: 'meeting-settings.changed',
      aggregateId: organizationId,
      aggregateVersion: next.version,
      organizationId,
      projectId: null,
      payload: {
        maxRetention: next.maxRetention,
        externalParticipants: next.externalParticipants,
      },
    });
    return this.toResponse(organizationId, next);
  }

  private toResponse(
    organizationId: string,
    entity: MeetingSettingsEntity | null,
  ): Settings {
    return {
      organizationId,
      maxRetention:
        entity?.maxRetention ?? DEFAULT_MEETING_SETTINGS.maxRetention,
      externalParticipants:
        entity?.externalParticipants ??
        DEFAULT_MEETING_SETTINGS.externalParticipants,
      botName: entity?.botName ?? DEFAULT_MEETING_SETTINGS.botName,
      version: entity?.version ?? 0,
    };
  }
}
