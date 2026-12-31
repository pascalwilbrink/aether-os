import { ForbiddenException, Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import {
  EpistemeEvents,
  mapPage,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@episteme/core';

import {
  nextResourceStatus,
  nextReviewDue,
  nextVersionState,
  personsIn,
  type VersionAction,
} from './domain/index.js';
import type {
  KnowledgeResourceEntity,
  KnowledgeReviewEntity,
  KnowledgeVersionEntity,
  StoredDecision,
} from './entities/index.js';
import { assertMatches, KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeAudit } from './knowledge-audit.service.js';
import { resourceEvent } from './knowledge-events.js';
import {
  alreadyApproved,
  attachmentsPending,
  invalidTransition,
  notApproved,
  notInReview,
  resourceArchived,
  selfApproval,
} from './knowledge.errors.js';
import { KnowledgeReviewRulesService } from './knowledge-review-rules.service.js';
import { KnowledgeConceptsService } from './knowledge-concepts.service.js';
import { KnowledgeMapper } from './knowledge.mapper.js';
import { KnowledgeStore } from './knowledge.store.js';

type Response = ApiTypes.KnowledgeVersionResponse;

const DECISIONS: Record<
  ApiTypes.KnowledgeDecision,
  {
    action: VersionAction;
    review: ApiTypes.KnowledgeReviewState;
    audit: ApiTypes.KnowledgeAuditAction;
  }
> = {
  approve: { action: 'approve', review: 'approved', audit: 'version_approved' },
  reject: { action: 'reject', review: 'rejected', audit: 'version_rejected' },
  request_changes: {
    action: 'request_changes',
    review: 'changes_requested',
    audit: 'changes_requested',
  },
};

/**
 * Review and publication (episteme/CLAUDE.md, Review and approval):
 * submitting a draft, withdrawing it, deciding (as many approvals from
 * different persons as the type's review rules ask, none submitting it
 * straight to approved), and publishing an approved version as the
 * resource's authoritative one. People decide and publish (Krepis gives
 * the permissions to people only).
 */
@Injectable()
export class KnowledgeReviewsService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly audit: KnowledgeAudit,
    private readonly events: EpistemeEvents,
    private readonly access: KnowledgeAccess,
    private readonly mapper: KnowledgeMapper,
    private readonly concepts: KnowledgeConceptsService,
    private readonly reviewRules: KnowledgeReviewRulesService,
  ) {}

  async list(
    organizationId: string,
    resourceId: string,
    versionId: string,
    page: PageRequest,
  ): Promise<Page<ApiTypes.KnowledgeReviewResponse>> {
    await this.access.assertOn(
      await this.store.resource(organizationId, resourceId),
      'read',
    );
    await this.store.version(organizationId, resourceId, versionId);
    const reviews = await this.store.pageReviews(
      organizationId,
      versionId,
      page,
    );
    return mapPage(reviews, (review) => this.mapper.toReviewResponse(review));
  }

  /** `draft` → `in_review`, opening a review for its checksum; repeating it returns it unchanged. */
  @Transactional()
  async submit(
    organizationId: string,
    resourceId: string,
    versionId: string,
    request: ApiTypes.CommentRequest | undefined,
    ifMatch: string | undefined,
  ): Promise<Response> {
    const { resource, version } = await this.load(
      organizationId,
      resourceId,
      versionId,
    );
    await this.access.assertCanEdit(resource, version);
    if (version.state === 'in_review') return this.respond(version);
    if (ifMatch !== undefined)
      assertMatches(ifMatch, version.revision, 'Version');
    await this.access.assertWritable(resource);
    if (version.state === 'draft') {
      await this.concepts.assertSubmittable(resource, version);
      const attachments = await this.store.attachmentsOf(version.id);
      if (attachments.some((attachment) => attachment.status === 'pending')) {
        throw attachmentsPending();
      }
    }
    const rules = await this.reviewRules.rulesFor(
      organizationId,
      resource.knowledgeType,
    );
    const now = this.transition(resource, version, 'submit');
    version.submittedAt = now;
    const review: KnowledgeReviewEntity = {
      id: uuidv7(),
      organizationId,
      resourceId,
      versionId,
      round: (await this.store.reviewCount(versionId)) + 1,
      state: 'open',
      checksum: version.checksum,
      comment: request?.comment ?? null,
      requestedBy: this.access.actor(),
      requestedAt: now,
      closedAt: null,
      approvalsRequired: rules.approvalsRequired,
      decisions: [],
    };
    await this.store.insertReview(review);
    await this.save(resource, version);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId,
      action: 'version_submitted',
      actor: review.requestedBy,
      reason: review.comment,
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-version.submitted', {
        resourceId,
        version: this.mapper.toVersionSnapshot(version),
        reviewId: review.id,
      }),
    );
    if (review.approvalsRequired === 0) {
      return this.approveWithoutReview(resource, version, review);
    }
    return this.respond(version);
  }

  /**
   * A type that needs no approvals: the review closes approved at once,
   * and the version is published when the submitter may publish it (an
   * agent's waits for a person).
   */
  private async approveWithoutReview(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
    review: KnowledgeReviewEntity,
  ): Promise<Response> {
    const actor = this.access.actor();
    const now = this.transition(resource, version, 'approve');
    version.approvedAt = now;
    review.state = 'approved';
    review.closedAt = now;
    await this.store.saveReview(review);
    await this.save(resource, version);
    await this.audit.record({
      organizationId: resource.organizationId,
      resourceId: resource.id,
      versionId: version.id,
      action: 'version_approved',
      actor,
      reason: 'The type needs no approvals.',
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-version.approved', {
        resourceId: resource.id,
        version: this.mapper.toVersionSnapshot(version),
        reviewId: review.id,
      }),
    );
    if (actor.subType === 'user' && this.access.can(resource, 'publish')) {
      return this.publishApproved(resource, version, null);
    }
    return this.respond(version);
  }

  /** `in_review` → `draft`, by whoever submitted it or the resource's owners and maintainers. */
  @Transactional()
  async withdraw(
    organizationId: string,
    resourceId: string,
    versionId: string,
    request: ApiTypes.CommentRequest | undefined,
  ): Promise<Response> {
    const { resource, version } = await this.load(
      organizationId,
      resourceId,
      versionId,
    );
    const review = await this.store.openReview(versionId);
    if (!review) throw notInReview();
    await this.access.assertCanEdit(resource, version, review.requestedBy);
    await this.access.assertWritable(resource);
    const now = this.transition(resource, version, 'withdraw');
    review.state = 'withdrawn';
    review.closedAt = now;
    await this.store.saveReview(review);
    await this.save(resource, version);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId,
      action: 'version_withdrawn',
      actor: this.access.actor(),
      reason: request?.comment ?? null,
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-version.returned', {
        resourceId,
        version: this.mapper.toVersionSnapshot(version),
        reviewId: review.id,
        reason: 'withdrawn',
      }),
    );
    return this.respond(version);
  }

  /**
   * A decision on the version's open review, which closes it. Approving
   * takes one of the resource's approvers, or `org:knowledge:publish` when it
   * names none; rejecting and asking for changes need a comment.
   */
  @Transactional()
  async decide(
    organizationId: string,
    resourceId: string,
    versionId: string,
    request: ApiTypes.KnowledgeDecisionRequest,
  ): Promise<Response> {
    const comment = request.comment?.trim() || null;
    if (request.decision !== 'approve' && !comment) {
      throw new ValidationProblemException([
        {
          pointer: '/comment',
          parameter: null,
          code: 'REQUIRED',
          detail: 'Say why, to reject or to ask for changes.',
        },
      ]);
    }
    const { resource, version } = await this.load(
      organizationId,
      resourceId,
      versionId,
    );
    await this.access.assertOn(resource, 'review');
    const review = await this.store.openReview(versionId);
    if (!review) throw notInReview();
    await this.access.assertWritable(resource);
    const persons = await this.access.callerPersons(organizationId);
    const actor = this.access.actor();
    if (request.decision === 'approve') {
      const rules = await this.reviewRules.rulesFor(
        organizationId,
        resource.knowledgeType,
      );
      if (!rules.authorMayApprove && version.authoredBy.sub === actor.sub) {
        throw selfApproval();
      }
      const approvedBy = (decision: StoredDecision) =>
        decision.decision === 'approve' &&
        (decision.decidedBy.sub === actor.sub ||
          (decision.personId !== null && persons.has(decision.personId)));
      if (review.decisions.some(approvedBy)) throw alreadyApproved();
      const approvers = personsIn(resource.stewards, ['approver']);
      const allowed =
        approvers.size > 0
          ? [...persons].some((person) => approvers.has(person))
          : this.access.can(resource, 'publish');
      if (!allowed) {
        throw new ForbiddenException(
          approvers.size > 0
            ? "Only the resource's approvers may approve it"
            : 'Approving a resource without approvers needs the permission to publish it',
        );
      }
    }
    const rule = DECISIONS[request.decision];
    const decidedAt = new Date();
    review.decisions = [
      ...review.decisions,
      {
        id: uuidv7(),
        decision: request.decision,
        comment,
        personId: [...persons][0] ?? null,
        decidedBy: actor,
        decidedAt: decidedAt.toISOString(),
      },
    ];
    const approvals = review.decisions.filter(
      (decision) => decision.decision === 'approve',
    ).length;
    if (
      request.decision === 'approve' &&
      approvals < review.approvalsRequired
    ) {
      // Not enough yet: the review stays open, the version in review.
      resource.version += 1;
      resource.updatedAt = decidedAt;
      await this.store.saveReview(review);
      await this.store.saveResource(resource);
      await this.audit.record({
        organizationId,
        resourceId,
        versionId,
        action: 'version_approved',
        actor,
        reason: comment,
        changes: {
          approvals: { from: approvals - 1, to: approvals },
        },
        at: decidedAt,
      });
      return this.respond(version);
    }
    const now = this.transition(resource, version, rule.action);
    if (request.decision === 'approve') version.approvedAt = now;
    review.state = rule.review;
    review.closedAt = now;
    await this.store.saveReview(review);
    await this.save(resource, version);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId,
      action: rule.audit,
      actor,
      reason: comment,
      at: now,
    });
    const reviewed = {
      resourceId,
      version: this.mapper.toVersionSnapshot(version),
      reviewId: review.id,
    };
    await this.events.emit(
      request.decision === 'approve'
        ? resourceEvent(resource, 'knowledge-version.approved', reviewed)
        : request.decision === 'reject'
          ? resourceEvent(resource, 'knowledge-version.rejected', reviewed)
          : resourceEvent(resource, 'knowledge-version.returned', {
              ...reviewed,
              reason: 'changes_requested',
            }),
    );
    return this.respond(version);
  }

  /**
   * `approved` → `published`: the resource's authoritative version, the one
   * before it and any other approved one superseded. Publishing the
   * published version returns it unchanged.
   */
  @Transactional()
  async publish(
    organizationId: string,
    resourceId: string,
    versionId: string,
    request: ApiTypes.CommentRequest | undefined,
  ): Promise<Response> {
    const { resource, version } = await this.load(
      organizationId,
      resourceId,
      versionId,
    );
    await this.access.assertOn(resource, 'publish');
    if (version.state === 'published') return this.respond(version);
    if (resource.status === 'archived') throw resourceArchived();
    if (version.state !== 'approved') throw notApproved();
    await this.access.assertWritable(resource);
    return this.publishApproved(resource, version, request?.comment ?? null);
  }

  /** An approved version becomes the resource's authoritative one. */
  private async publishApproved(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
    comment: string | null,
  ): Promise<Response> {
    const { organizationId, id: resourceId } = resource;
    const versionId = version.id;
    const status = nextResourceStatus(resource.status, 'publish');
    if (!status) throw invalidTransition('Publishing', resource.status);
    const actor = this.access.actor();
    const now = this.transition(resource, version, 'publish');
    version.publishedAt = now;
    // Seshat indexes it and answers (KnowledgeIndexingListener).
    Object.assign(version, {
      indexingStatus: 'pending',
      indexingItemId: null,
      indexingChunkCount: null,
      indexingError: null,
      indexingRequestedAt: now,
      indexingUpdatedAt: now,
    } satisfies Partial<KnowledgeVersionEntity>);
    const previousId = resource.publishedVersionId;
    const superseded = (
      await this.store.versionsIn(resourceId, ['approved', 'published'])
    ).filter((other) => other.id !== version.id);
    for (const other of superseded) {
      other.state = nextVersionState(other.state, 'supersede') ?? other.state;
      other.updatedAt = now;
      await this.store.saveVersion(other);
      await this.audit.record({
        organizationId,
        resourceId,
        versionId: other.id,
        action: 'version_superseded',
        actor,
        changes: { supersededBy: { from: null, to: version.id } },
        at: now,
      });
    }
    // A publication is a review: the next one is due an interval from now,
    // and an expiry that has applied (or passed) no longer does.
    if (
      resource.status === 'expired' ||
      (resource.expiresAt && resource.expiresAt <= now)
    ) {
      resource.expiresAt = null;
    }
    resource.status = status;
    resource.publishedVersionId = version.id;
    resource.publishedAt = now;
    resource.lastReviewedAt = now;
    resource.reviewDueAt = nextReviewDue(now, resource.reviewIntervalDays);
    // A concept's title follows its published preferred label.
    const title = version.fields?.prefLabel;
    const retitled =
      title && title !== resource.title
        ? { title: { from: resource.title, to: title } }
        : undefined;
    if (title) resource.title = title;
    await this.save(resource, version);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId,
      action: 'version_published',
      actor,
      reason: comment,
      ...(retitled ? { changes: retitled } : {}),
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-version.published', {
        resource: this.mapper.toResourceSnapshot(resource),
        version: this.mapper.toVersionSnapshot(version),
        previousVersionId: previousId,
      }),
    );
    const previous = superseded.find((other) => other.id === previousId);
    if (previous) {
      await this.events.emit(
        resourceEvent(resource, 'knowledge-version.withdrawn', {
          resourceId,
          version: this.mapper.toVersionSnapshot(previous),
          reason: 'superseded',
        }),
      );
    }
    return this.respond(version);
  }

  private async load(
    organizationId: string,
    resourceId: string,
    versionId: string,
  ): Promise<{
    resource: KnowledgeResourceEntity;
    version: KnowledgeVersionEntity;
  }> {
    const resource = await this.store.resource(
      organizationId,
      resourceId,
      true,
    );
    const version = await this.store.version(
      organizationId,
      resourceId,
      versionId,
    );
    return { resource, version };
  }

  /** Applies the action to the version (`INVALID_TRANSITION` otherwise) and bumps the resource. */
  private transition(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
    action: VersionAction,
  ): Date {
    const state = nextVersionState(version.state, action);
    if (!state)
      throw invalidTransition(
        `To ${action.replace('_', ' ')} the version`,
        version.state,
      );
    const now = new Date();
    version.state = state;
    version.updatedAt = now;
    resource.openVersionId =
      state === 'draft' || state === 'in_review'
        ? version.id
        : resource.openVersionId === version.id
          ? null
          : resource.openVersionId;
    resource.version += 1;
    resource.updatedAt = now;
    return now;
  }

  private async save(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
  ): Promise<void> {
    await this.store.saveVersion(version);
    await this.store.saveResource(resource);
  }

  private async respond(
    version: KnowledgeVersionEntity,
  ): Promise<ApiTypes.KnowledgeVersionResponse> {
    return this.mapper.toVersionResponse(
      version,
      await this.store.attachmentsOf(version.id),
    );
  }
}
