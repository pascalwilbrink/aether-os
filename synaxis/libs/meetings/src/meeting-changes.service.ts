import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Observable, Subject, filter } from 'rxjs';
import { LessThan, MoreThan, type Repository } from 'typeorm';

import type { ApiTypes, Env } from '@synaxis/core';

import { MeetingChangeEntity } from './entities/index.js';

/**
 * One change on a meeting's stream, with its ID: the meeting as it was
 * after a change, or a live transcript's new segments.
 */
export type MeetingChange =
  | {
      id: string;
      meetingId: string;
      kind: 'meeting';
      meeting: ApiTypes.Meeting;
    }
  | {
      id: string;
      meetingId: string;
      kind: 'segments';
      segments: ApiTypes.LiveSegments;
    };

const BATCH = 500;

/**
 * Meetings' streams (docs/synaxis.md, Real-time): every change writes the
 * meeting as it is now to `meeting_changes` in its transaction; one poller
 * per instance reads new rows in ID order and hands them to the streams
 * open on it, so every instance's streams see every instance's changes.
 * Rows are pruned after `MEETING_CHANGES_RETENTION_HOURS`.
 */
@Injectable()
export class MeetingChangesService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(MeetingChangesService.name);
  private readonly changes$ = new Subject<MeetingChange>();
  private lastId: string | null = null;
  private timer: NodeJS.Timeout | undefined;
  private polling = false;
  private lastPrune = 0;

  constructor(
    @InjectRepository(MeetingChangeEntity)
    private readonly rows: Repository<MeetingChangeEntity>,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Records a change, in the caller's transaction. */
  async record(meeting: ApiTypes.Meeting): Promise<void> {
    await this.rows.insert({
      meetingId: meeting.id,
      organizationId: meeting.organizationId,
      projectId: meeting.projectId,
      kind: 'meeting',
      meeting,
      segments: null,
      at: new Date(),
    });
  }

  /** Records a live transcript's new segments, in the caller's transaction. */
  async recordSegments(
    meeting: { id: string; organizationId: string; projectId: string | null },
    segments: ApiTypes.LiveSegments,
  ): Promise<void> {
    await this.rows.insert({
      meetingId: meeting.id,
      organizationId: meeting.organizationId,
      projectId: meeting.projectId,
      kind: 'segments',
      meeting: null,
      segments,
      at: new Date(),
    });
  }

  /**
   * A meeting's changes from now on, after those since `lastEventId` (a
   * change's ID the client saw last) that are still kept.
   */
  stream(meetingId: string, lastEventId?: string): Observable<MeetingChange> {
    return new Observable<MeetingChange>((subscriber) => {
      const resume = lastEventId && /^\d{1,19}$/.test(lastEventId);
      // While the missed changes are read, live ones wait, so the order holds.
      let waiting: MeetingChange[] | null = resume ? [] : null;
      let seen = resume ? BigInt(lastEventId) : 0n;
      const deliver = (change: MeetingChange) => {
        if (BigInt(change.id) <= seen) return;
        seen = BigInt(change.id);
        subscriber.next(change);
      };
      const live = this.changes$
        .pipe(filter((change) => change.meetingId === meetingId))
        .subscribe({
          next: (change) => (waiting ? waiting.push(change) : deliver(change)),
          complete: () => subscriber.complete(),
        });
      if (resume) {
        this.rows
          .find({
            where: { meetingId, id: MoreThan(lastEventId) },
            order: { id: 'ASC' },
            take: BATCH,
          })
          .then((rows) => {
            rows.map(toChange).forEach(deliver);
            const held = waiting ?? [];
            waiting = null;
            held.forEach(deliver);
          })
          .catch((error: unknown) => subscriber.error(error));
      }
      return () => live.unsubscribe();
    });
  }

  onApplicationBootstrap(): void {
    const interval = this.config.get('MEETING_STREAM_POLL_MS', { infer: true });
    if (interval <= 0) return;
    this.timer = setInterval(() => void this.poll(), interval);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
    this.changes$.complete();
  }

  /** Hands new changes to the streams, and prunes old ones now and then. */
  async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      if (this.lastId === null) {
        // Only what happens from now on: a client resumes with Last-Event-ID.
        const latest = await this.rows.find({ order: { id: 'DESC' }, take: 1 });
        this.lastId = latest[0]?.id ?? '0';
      }
      for (;;) {
        const rows = await this.rows.find({
          where: { id: MoreThan(this.lastId) },
          order: { id: 'ASC' },
          take: BATCH,
        });
        for (const row of rows) {
          this.changes$.next(toChange(row));
          this.lastId = row.id;
        }
        if (rows.length < BATCH) break;
      }
      await this.pruneNow();
    } catch (error) {
      this.logger.warn(`Couldn't read meeting changes: ${String(error)}`);
    } finally {
      this.polling = false;
    }
  }

  private async pruneNow(): Promise<void> {
    if (Date.now() - this.lastPrune < 60_000) return;
    this.lastPrune = Date.now();
    const hours = this.config.get('MEETING_CHANGES_RETENTION_HOURS', {
      infer: true,
    });
    await this.rows.delete({
      at: LessThan(new Date(Date.now() - hours * 3_600_000)),
    });
  }
}

function toChange(row: MeetingChangeEntity): MeetingChange {
  return row.kind === 'segments' && row.segments
    ? {
        id: row.id,
        meetingId: row.meetingId,
        kind: 'segments',
        segments: row.segments,
      }
    : {
        id: row.id,
        meetingId: row.meetingId,
        kind: 'meeting',
        meeting: row.meeting!,
      };
}
