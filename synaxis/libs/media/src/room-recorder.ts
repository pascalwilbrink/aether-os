import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { runWithLogContext, type Env } from '@synaxis/core';
import {
  MeetingsService,
  RoomProvider,
  type RecordingEntity,
} from '@synaxis/meetings';

import {
  fetchToFile,
  MediaFiles,
  UnconfiguredMediaFiles,
} from './media-files.js';
import { RecordingsService } from './recordings.service.js';
import { RoomRecordingStorage } from './room-recording-storage.js';

/** Tries at starting or keeping a room's recording before it's given up. */
export const ROOM_RECORDING_ATTEMPTS = 6;
/** How long a claimed recording is left to its instance. */
const LEASE_MS = 5 * 60_000;
/** How often a recording still going is looked at, without a webhook. */
const CHECK_LIVE_MS = 10 * 60_000;
const CHECK_ENDED_MS = 60_000;

const CONTENT_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  ogg: 'audio/ogg',
};

/**
 * Records the rooms Synaxis hosts (docs/synaxis.md, Live transcripts and
 * rooms): a live `aether_room` channel whose meeting keeps audio or video
 * gets a recording, started on LiveKit's egress (mixed into one file, audio
 * only or with video, written to the staging bucket), which ends when the
 * room closes. LiveKit's `egress_ended` webhook (or a look every few
 * minutes) has it collected: read from the staging bucket into Loculus as
 * the organization's file, `recording.available`, and the staging copy
 * deleted. Failures are retried with backoff, then the recording is
 * `failed`. `tick()` runs one round (tests).
 */
@Injectable()
export class RoomRecorder
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RoomRecorder.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  private readonly maxBytes: number;

  constructor(
    private readonly recordings: RecordingsService,
    private readonly meetings: MeetingsService,
    private readonly rooms: RoomProvider,
    private readonly storage: RoomRecordingStorage,
    private readonly files: MediaFiles,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.maxBytes = config.get('MEETING_MEDIA_MAX_BYTES', { infer: true });
  }

  /** Whether rooms are recorded here at all. */
  get enabled(): boolean {
    return (
      this.rooms.recordable &&
      this.storage.available &&
      !(this.files instanceof UnconfiguredMediaFiles)
    );
  }

  onApplicationBootstrap(): void {
    const interval = this.config.get('BOT_DISPATCH_POLL_MS', { infer: true });
    if (interval > 0 && this.enabled) {
      this.timer = setInterval(() => void this.beat(), interval);
    }
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async beat(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await runWithLogContext({}, () => this.tick());
    } catch (error) {
      this.logger.error(`Recording rooms failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  async tick(now = new Date()): Promise<void> {
    if (!this.enabled) return;
    await this.recordings.enrollRooms(now);
    for (const recording of await this.recordings.claimRooms(now, LEASE_MS)) {
      await runWithLogContext(
        { organizationId: recording.organizationId },
        () => this.step(recording, now),
      ).catch((error: unknown) => this.retry(recording, error, now));
    }
  }

  /** LiveKit's webhook: a recording ended, collect it now. */
  async ended(egressId: string): Promise<void> {
    await this.recordings.nudgeRoom(egressId);
  }

  private async step(recording: RecordingEntity, now: Date): Promise<void> {
    const meeting = await this.meetings.load(recording.meetingId);
    const channel = meeting?.channels?.find(
      (c) => c.id === recording.channelId,
    );
    const live = channel?.status === 'live' && Boolean(channel.roomName);

    if (!recording.egressId) {
      if (!live || !channel?.roomName) {
        await this.give(recording, 'The room closed before it was recorded');
        return;
      }
      const egressId = await this.rooms.startRecording(channel.roomName, {
        audioOnly: recording.medium === 'audio',
        key: recording.egressKey as string,
      });
      await this.recordings.updateRoom(recording.id, {
        egressId,
        collectAttempts: 0,
        collectAfter: new Date(now.getTime() + CHECK_LIVE_MS),
      });
      return;
    }

    const state = await this.rooms.recordingState(recording.egressId);
    if (state.status === 'active') {
      await this.recordings.updateRoom(recording.id, {
        collectAfter: new Date(
          now.getTime() + (live ? CHECK_LIVE_MS : CHECK_ENDED_MS),
        ),
      });
      return;
    }
    if (state.status === 'failed') {
      await this.give(recording, `LiveKit's egress: ${state.error}`);
      return;
    }
    await this.collect(recording);
  }

  private async collect(recording: RecordingEntity): Promise<void> {
    const key = recording.egressKey as string;
    const format = recording.format ?? 'mp4';
    const file = await fetchToFile(
      await this.storage.downloadUrl(key),
      this.maxBytes,
    );
    try {
      const fileId = await this.files.store(recording.organizationId, {
        fileName: `${recording.medium}-room-${recording.channelId}.${format}`,
        contentType: CONTENT_TYPES[format] ?? 'application/octet-stream',
        file,
      });
      await this.recordings.finishRoom(recording.id, {
        fileId,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
      });
    } finally {
      await file.dispose();
    }
    await this.discard(key);
  }

  private async retry(
    recording: RecordingEntity,
    error: unknown,
    now: Date,
  ): Promise<void> {
    const message = (error as Error).message;
    this.logger.warn(`Room recording ${recording.id}: ${message}`);
    const attempts = recording.collectAttempts + 1;
    if (attempts >= ROOM_RECORDING_ATTEMPTS) {
      await this.give(recording, message);
      return;
    }
    await this.recordings.updateRoom(recording.id, {
      collectAttempts: attempts,
      collectAfter: new Date(now.getTime() + 30_000 * 2 ** (attempts - 1)),
    });
  }

  private async give(recording: RecordingEntity, failure: string) {
    await this.recordings.finishRoom(recording.id, { failure });
    if (recording.egressKey) await this.discard(recording.egressKey);
  }

  /** The staging copy goes; one that isn't there is nothing. */
  private async discard(key: string): Promise<void> {
    await this.storage.remove(key).catch((error: unknown) => {
      this.logger.warn(`Staging copy ${key}: ${(error as Error).message}`);
    });
  }
}
