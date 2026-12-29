import { Injectable, Logger } from '@nestjs/common';

import { BotsService, MeetingBotProvider } from '@synaxis/bots';
import { OnDomainEvent, TENANT_PURGE, type TenantPurge } from '@synaxis/core';

import { MediaFiles } from './media-files.js';
import { RecordingsService } from './recordings.service.js';
import { RoomRecordingStorage } from './room-recording-storage.js';
import { TranscriptsService } from './transcripts.service.js';

/**
 * A deleted organization's or project's recordings and transcripts in
 * Loculus, its rooms' recordings still in the staging bucket, and its
 * bots' copies at the provider, before Krepis's purge
 * deletes the rows (docs/deletion.md). A project's meetings' files are the
 * organization's in Loculus, so they're deleted here; an organization's go
 * with Loculus's own purge too.
 */
@Injectable()
export class MediaPurge {
  private readonly logger = new Logger(MediaPurge.name);

  constructor(
    private readonly bots: BotsService,
    private readonly provider: MeetingBotProvider,
    private readonly files: MediaFiles,
    private readonly recordings: RecordingsService,
    private readonly transcripts: TranscriptsService,
    private readonly staging: RoomRecordingStorage,
  ) {}

  @OnDomainEvent(TENANT_PURGE)
  async onPurge(tenant: TenantPurge): Promise<void> {
    const meetingIds =
      tenant.projectId === null
        ? undefined
        : await this.bots.meetingIdsOfProject(
            tenant.organizationId,
            tenant.projectId,
          );
    if (meetingIds?.length === 0) return;
    const fileIds = [
      ...(await this.recordings.filesOf({
        organizationId: tenant.organizationId,
        meetingIds,
      })),
      ...(await this.transcripts.filesOf(tenant.organizationId, meetingIds)),
    ];
    for (const fileId of fileIds) {
      await this.files.remove(tenant.organizationId, fileId);
    }
    // Rooms' recordings not collected yet, still in the staging bucket.
    for (const key of await this.recordings.stagedOf({
      organizationId: tenant.organizationId,
      meetingIds,
    })) {
      await this.staging.remove(key).catch((error: unknown) => {
        this.logger.warn(`Staging copy ${key}: ${(error as Error).message}`);
      });
    }
    for (const bot of await this.bots.findAll({
      organizationId: tenant.organizationId,
    })) {
      if (meetingIds && !meetingIds.includes(bot.meetingId)) continue;
      if (bot.mediaStatus === 'collected') continue;
      await this.provider
        .release(bot.organizationId, bot.id)
        .catch((error: unknown) => {
          this.logger.warn(
            `Bot ${bot.id}'s copies at the provider: ${(error as Error).message}`,
          );
        });
    }
  }
}
