import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import {
  EpistemeEvents,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
} from '@episteme/core';

import {
  AUTHORITATIVE,
  nextResourceStatus,
  nextReviewDue,
} from './domain/index.js';
import type { KnowledgeResourceEntity } from './entities/index.js';
import { KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeAudit } from './knowledge-audit.service.js';
import { resourceEvent } from './knowledge-events.js';
import { KnowledgeResourcesService } from './knowledge-resources.service.js';
import { invalidTransition } from './knowledge.errors.js';
import { KnowledgeMapper } from './knowledge.mapper.js';
import { KnowledgeStore } from './knowledge.store.js';

type Response = ApiTypes.KnowledgeResourceResponse;

export const SCHEDULE_OPTIONS = Symbol('SCHEDULE_OPTIONS');

export interface ScheduleOptions {
  /** How often reviews coming due and expiries are looked for; 0 turns the timer off (`tick` runs it). */
  pollIntervalMs: number;
  /** Resources handled per transaction. */
  batchSize?: number;
}

/**
 * Review schedules and expiry (episteme/CLAUDE.md, Lifecycle): setting a
 * resource's schedule, a person confirming its review, and the poller that
 * marks resources `under_review` when a review is due and `expired` at
 * `expiresAt`. Instances share the poller's work (`SKIP LOCKED`).
 */
@Injectable()
export class KnowledgeSchedulesService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(KnowledgeSchedulesService.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<number> | undefined;

  constructor(
    private readonly store: KnowledgeStore,
    private readonly audit: KnowledgeAudit,
    private readonly events: EpistemeEvents,
    private readonly access: KnowledgeAccess,
    private readonly mapper: KnowledgeMapper,
    private readonly resources: KnowledgeResourcesService,
    @Inject(SCHEDULE_OPTIONS) private readonly options: ScheduleOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.pollIntervalMs <= 0) return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.tick()
        .catch((error: unknown) => {
          this.logger.warn(`Schedule poll failed: ${String(error)}`);
          return 0;
        })
        .finally(() => {
          this.running = undefined;
        });
    }, this.options.pollIntervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  @Transactional()
  async setSchedule(
    organizationId: string,
    resourceId: string,
    request: ApiTypes.KnowledgeReviewScheduleRequest,
    ifMatch: string | undefined,
  ): Promise<Response> {
    const resource = await this.store.resource(
      organizationId,
      resourceId,
      true,
    );
    await this.access.assertOwnerOr(resource, 'govern');
    await this.access.assertWritable(resource, ifMatch);
    const now = new Date();
    const expiresAt =
      request.expiresAt === null ? null : new Date(request.expiresAt);
    const unchanged =
      request.reviewIntervalDays === resource.reviewIntervalDays &&
      (expiresAt?.getTime() ?? null) ===
        (resource.expiresAt?.getTime() ?? null);
    if (unchanged) return this.resources.presentOne(resource);
    if (expiresAt && expiresAt <= now) {
      throw new ValidationProblemException([
        {
          pointer: '/expiresAt',
          parameter: null,
          code: 'INVALID',
          detail: 'expiresAt must be in the future.',
        },
      ]);
    }
    const before = {
      reviewIntervalDays: resource.reviewIntervalDays,
      expiresAt: resource.expiresAt?.toISOString() ?? null,
    };
    resource.reviewIntervalDays = request.reviewIntervalDays;
    resource.expiresAt = expiresAt;
    // Due an interval after the last publication or confirmation; a
    // resource never published has nothing to review yet.
    resource.reviewDueAt = nextReviewDue(
      resource.lastReviewedAt ?? resource.publishedAt,
      resource.reviewIntervalDays,
    );
    this.touch(resource, now);
    await this.store.saveResource(resource);
    await this.audit.record({
      organizationId,
      resourceId,
      action: 'review_schedule_changed',
      actor: this.access.actor(),
      changes: {
        reviewIntervalDays: {
          from: before.reviewIntervalDays,
          to: resource.reviewIntervalDays,
        },
        expiresAt: {
          from: before.expiresAt,
          to: resource.expiresAt?.toISOString() ?? null,
        },
      },
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-resource.updated', {
        resource: this.mapper.toResourceSnapshot(resource),
        changedFields: ['reviewSchedule'],
      }),
    );
    return this.resources.presentOne(resource);
  }

  /** A person confirms the published version is still right. */
  @Transactional()
  async confirmReview(
    organizationId: string,
    resourceId: string,
    request: ApiTypes.CommentRequest | undefined,
    ifMatch: string | undefined,
  ): Promise<Response> {
    const resource = await this.store.resource(
      organizationId,
      resourceId,
      true,
    );
    await this.access.assertOn(resource, 'read');
    if (this.access.actor().subType !== 'user') {
      throw new ForbiddenException('Only people confirm a review');
    }
    const allowed =
      this.access.can(resource, 'publish') ||
      (this.access.can(resource, 'draft') &&
        (await this.access.isSteward(resource, ['owner', 'approver'])));
    if (!allowed) {
      throw new ForbiddenException(
        "Only the resource's owners and approvers, or those who may publish it, may confirm its review",
      );
    }
    await this.access.assertWritable(resource, ifMatch);
    const status = nextResourceStatus(resource.status, 'confirm_review');
    if (!status || !resource.publishedVersionId) {
      throw invalidTransition('Confirming its review', resource.status);
    }
    const now = new Date();
    const previous = {
      status: resource.status,
      reviewDueAt: resource.reviewDueAt?.toISOString() ?? null,
    };
    resource.status = status;
    resource.lastReviewedAt = now;
    resource.reviewDueAt = nextReviewDue(now, resource.reviewIntervalDays);
    this.touch(resource, now);
    await this.store.saveResource(resource);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId: resource.publishedVersionId,
      action: 'review_confirmed',
      actor: this.access.actor(),
      reason: request?.comment ?? null,
      changes: {
        ...(previous.status !== status
          ? { status: { from: previous.status, to: status } }
          : {}),
        reviewDueAt: {
          from: previous.reviewDueAt,
          to: resource.reviewDueAt?.toISOString() ?? null,
        },
      },
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-resource.reviewed', {
        resource: this.mapper.toResourceSnapshot(resource),
        nextReviewDueAt: resource.reviewDueAt?.toISOString() ?? null,
      }),
    );
    return this.resources.presentOne(resource);
  }

  /**
   * One round of the poller: every resource whose review came due or that
   * expired by `now`, in batches; returns how many changed.
   */
  async tick(now = new Date()): Promise<number> {
    let changed = 0;
    for (;;) {
      const handled = await this.batch(now);
      changed += handled;
      if (handled < (this.options.batchSize ?? 100)) return changed;
    }
  }

  @Transactional()
  private async batch(now: Date): Promise<number> {
    const due = await this.store.dueResources(
      now,
      this.options.batchSize ?? 100,
    );
    for (const resource of due) {
      if (
        resource.expiresAt &&
        resource.expiresAt <= now &&
        AUTHORITATIVE.includes(resource.status)
      ) {
        await this.expire(resource, now);
      } else if (resource.reviewDueAt && resource.reviewDueAt <= now) {
        await this.reviewDue(resource, now);
      }
    }
    return due.length;
  }

  private async reviewDue(
    resource: KnowledgeResourceEntity,
    now: Date,
  ): Promise<void> {
    const status = nextResourceStatus(resource.status, 'review_due');
    if (!status) return;
    const reviewDueAt = resource.reviewDueAt!;
    resource.status = status;
    this.touch(resource, now);
    await this.store.saveResource(resource);
    await this.audit.record({
      organizationId: resource.organizationId,
      resourceId: resource.id,
      action: 'review_due',
      actor: null,
      changes: {
        status: { from: 'active', to: status },
        reviewDueAt: reviewDueAt.toISOString(),
      },
      at: now,
    });
    // Outside a request: Episteme's own change, no actor.
    await this.events.emit(
      resourceEvent(resource, 'knowledge-resource.review-due', {
        resource: this.mapper.toResourceSnapshot(resource),
        reviewDueAt: reviewDueAt.toISOString(),
      }),
    );
  }

  /** No longer authoritative: Seshat withdraws its published version, which stays readable here. */
  private async expire(
    resource: KnowledgeResourceEntity,
    now: Date,
  ): Promise<void> {
    const status = nextResourceStatus(resource.status, 'expire');
    if (!status) return;
    const from = resource.status;
    const expiresAt = resource.expiresAt!;
    resource.status = status;
    resource.reviewDueAt = null;
    this.touch(resource, now);
    await this.store.saveResource(resource);
    await this.audit.record({
      organizationId: resource.organizationId,
      resourceId: resource.id,
      versionId: resource.publishedVersionId,
      action: 'resource_expired',
      actor: null,
      changes: {
        status: { from, to: status },
        expiresAt: expiresAt.toISOString(),
      },
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-resource.expired', {
        resource: this.mapper.toResourceSnapshot(resource),
        expiresAt: expiresAt.toISOString(),
        withdrawnVersionId: resource.publishedVersionId,
      }),
    );
    await this.withdrawPublished(resource, 'resource_expired');
  }

  /** `knowledge-version.withdrawn` for the published version, so Seshat stops serving it. */
  async withdrawPublished(
    resource: KnowledgeResourceEntity,
    reason: 'resource_expired' | 'resource_superseded',
  ): Promise<void> {
    if (!resource.publishedVersionId) return;
    const version = await this.store.version(
      resource.organizationId,
      resource.id,
      resource.publishedVersionId,
    );
    await this.events.emit(
      resourceEvent(resource, 'knowledge-version.withdrawn', {
        resourceId: resource.id,
        version: this.mapper.toVersionSnapshot(version),
        reason,
      }),
    );
  }

  private touch(resource: KnowledgeResourceEntity, now: Date): void {
    resource.version += 1;
    resource.updatedAt = now;
  }
}
