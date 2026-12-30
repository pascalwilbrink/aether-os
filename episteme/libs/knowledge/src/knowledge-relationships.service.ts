import { ForbiddenException, Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import {
  EpistemeEvents,
  isUniqueViolation,
  Transactional,
  ValidationProblemException,
  type ApiTypes,
} from '@episteme/core';

import { AUTHORITATIVE, nextResourceStatus } from './domain/index.js';
import type {
  KnowledgeRelationshipEntity,
  KnowledgeResourceEntity,
} from './entities/index.js';
import { KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeAudit } from './knowledge-audit.service.js';
import { resourceEvent } from './knowledge-events.js';
import { KnowledgeRelationshipStore } from './knowledge-relationship.store.js';
import { KnowledgeSchedulesService } from './knowledge-schedules.service.js';
import {
  invalidTransition,
  relationshipCycle,
  relationshipExists,
  unknownResource,
  unknownVersion,
} from './knowledge.errors.js';
import { KnowledgeMapper } from './knowledge.mapper.js';
import { KnowledgeStore } from './knowledge.store.js';

type RelationshipType = ApiTypes.KnowledgeRelationshipType;

/** Links whose chains can't lead back to where they start. */
const ACYCLIC: readonly RelationshipType[] = ['depends_on', 'part_of'];

/** Links meaning "changes to the target affect me" (dependents). */
const DEPENDS: readonly RelationshipType[] = [
  'depends_on',
  'implements',
  'part_of',
  'derived_from',
];

const MAX_LISTED = 500;
const MAX_DEPENDENTS = 200;

/**
 * Typed links between resources and supersession (episteme/CLAUDE.md,
 * ResourceRelationship): adding and removing a resource's links, listing
 * them and what depends on it, and one resource replacing another.
 */
@Injectable()
export class KnowledgeRelationshipsService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly links: KnowledgeRelationshipStore,
    private readonly audit: KnowledgeAudit,
    private readonly events: EpistemeEvents,
    private readonly access: KnowledgeAccess,
    private readonly schedules: KnowledgeSchedulesService,
    private readonly mapper: KnowledgeMapper,
  ) {}

  async list(
    organizationId: string,
    resourceId: string,
    query: ApiTypes.ListKnowledgeRelationshipsData['query'],
  ): Promise<ApiTypes.KnowledgeRelationshipList> {
    const resource = await this.store.resource(organizationId, resourceId);
    await this.access.assertOn(resource, 'read');
    const links = await this.links.of(
      resourceId,
      query?.direction ?? 'both',
      query?.type,
      MAX_LISTED,
    );
    const others = await this.readable(
      organizationId,
      links.map((link) =>
        link.fromResourceId === resourceId
          ? link.toResourceId
          : link.fromResourceId,
      ),
    );
    return {
      items: links.flatMap((link) => {
        const outgoing = link.fromResourceId === resourceId;
        const other = others.get(
          outgoing ? link.toResourceId : link.fromResourceId,
        );
        return other
          ? [
              this.mapper.toRelationship(
                link,
                outgoing ? 'outgoing' : 'incoming',
                other,
              ),
            ]
          : [];
      }),
    };
  }

  @Transactional()
  async add(
    organizationId: string,
    resourceId: string,
    request: ApiTypes.KnowledgeRelationshipRequest,
    ifMatch: string | undefined,
  ): Promise<ApiTypes.KnowledgeRelationship> {
    if (request.type === 'supersedes') {
      throw new ValidationProblemException([
        {
          pointer: '/type',
          parameter: null,
          code: 'INVALID',
          detail: 'A supersedes link is made by superseding the resource.',
        },
      ]);
    }
    const resource = await this.store.resource(
      organizationId,
      resourceId,
      true,
    );
    await this.access.assertOwnerOr(resource, 'govern');
    await this.access.assertWritable(resource, ifMatch);
    const other = await this.store.findResource(
      organizationId,
      request.toResourceId,
    );
    if (
      !other ||
      other.id === resource.id ||
      other.status === 'archived' ||
      !(await this.access.filterReadable([other])).length
    ) {
      throw unknownResource(request.toResourceId);
    }
    const toVersionId = request.toVersionId ?? null;
    if (toVersionId && !(await this.store.findVersion(other.id, toVersionId))) {
      throw unknownVersion(toVersionId);
    }
    if (await this.links.find(resource.id, other.id, request.type)) {
      throw relationshipExists();
    }
    if (
      ACYCLIC.includes(request.type) &&
      (await this.links.reaches(other.id, resource.id, request.type))
    ) {
      throw relationshipCycle(request.type);
    }
    const now = this.touch(resource);
    const link: KnowledgeRelationshipEntity = {
      id: uuidv7(),
      organizationId,
      fromResourceId: resource.id,
      toResourceId: other.id,
      toVersionId,
      type: request.type,
      createdBy: this.access.actor(),
      createdAt: now,
    };
    try {
      await this.links.insert(link);
    } catch (error) {
      if (isUniqueViolation(error)) throw relationshipExists();
      throw error;
    }
    await this.store.saveResource(resource);
    await this.recordLink(resource, link, 'relationship_added', now);
    return this.mapper.toRelationship(link, 'outgoing', other);
  }

  @Transactional()
  async remove(
    organizationId: string,
    resourceId: string,
    relationshipId: string,
    ifMatch: string | undefined,
  ): Promise<void> {
    const resource = await this.store.resource(
      organizationId,
      resourceId,
      true,
    );
    await this.access.assertOwnerOr(resource, 'govern');
    const link = await this.links.outgoing(resourceId, relationshipId);
    await this.access.assertWritable(resource, ifMatch);
    if (link.type === 'supersedes') {
      const target = await this.store.findResource(
        organizationId,
        link.toResourceId,
      );
      if (target?.status === 'superseded') {
        throw invalidTransition(
          'Removing the supersedes link',
          'superseding the other resource',
        );
      }
    }
    const now = this.touch(resource);
    await this.links.delete(link.id);
    await this.store.saveResource(resource);
    await this.recordLink(resource, link, 'relationship_removed', now);
  }

  /** What would be affected if the resource changed, nearest first. */
  async dependents(
    organizationId: string,
    resourceId: string,
    depth = 3,
  ): Promise<ApiTypes.KnowledgeDependents> {
    const resource = await this.store.resource(organizationId, resourceId);
    await this.access.assertOn(resource, 'read');
    const seen = new Set([resourceId]);
    const items: ApiTypes.KnowledgeDependent[] = [];
    let frontier = [resourceId];
    let truncated = false;
    for (
      let distance = 1;
      distance <= depth && frontier.length > 0;
      distance++
    ) {
      const links = await this.links.to(frontier, DEPENDS);
      const candidates = links.filter((link) => !seen.has(link.fromResourceId));
      const others = await this.readable(
        organizationId,
        candidates.map((link) => link.fromResourceId),
      );
      const next: string[] = [];
      for (const link of candidates) {
        const other = others.get(link.fromResourceId);
        if (!other || other.status === 'archived' || seen.has(other.id)) {
          continue;
        }
        if (items.length >= MAX_DEPENDENTS) {
          truncated = true;
          break;
        }
        seen.add(other.id);
        next.push(other.id);
        items.push({
          resource: this.mapper.toResourceReference(other),
          distance,
          type: link.type,
          via: link.toResourceId,
        });
      }
      if (truncated) break;
      frontier = next;
    }
    return { resourceId, depth, items, truncated };
  }

  /** Another resource replaces this one. */
  @Transactional()
  async supersede(
    organizationId: string,
    resourceId: string,
    request: ApiTypes.KnowledgeSupersedeRequest,
    ifMatch: string | undefined,
  ): Promise<KnowledgeResourceEntity> {
    const resource = await this.store.resource(
      organizationId,
      resourceId,
      true,
    );
    await this.access.assertOwnerOr(resource, 'publish');
    if (this.access.actor().subType !== 'user') {
      throw new ForbiddenException('Only people supersede a resource');
    }
    if (
      resource.status === 'superseded' &&
      resource.supersededBy === request.byResourceId
    ) {
      return resource;
    }
    await this.access.assertWritable(resource, ifMatch);
    const status = nextResourceStatus(resource.status, 'supersede');
    if (!status) {
      throw invalidTransition('Superseding the resource', resource.status);
    }
    const by = await this.store.findResource(
      organizationId,
      request.byResourceId,
    );
    if (
      !by ||
      by.id === resource.id ||
      !by.publishedVersionId ||
      !AUTHORITATIVE.includes(by.status) ||
      !(await this.access.filterReadable([by])).length
    ) {
      throw unknownResource(request.byResourceId);
    }
    const wasAuthoritative = AUTHORITATIVE.includes(resource.status);
    const from = resource.status;
    const actor = this.access.actor();
    const now = this.touch(resource);
    resource.status = status;
    resource.supersededBy = by.id;
    resource.reviewDueAt = null;
    await this.store.saveResource(resource);
    await this.audit.record({
      organizationId,
      resourceId,
      versionId: resource.publishedVersionId,
      action: 'resource_superseded',
      actor,
      reason: request.reason ?? null,
      changes: {
        status: { from, to: status },
        supersededBy: { from: null, to: by.id },
      },
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-resource.superseded', {
        resource: this.mapper.toResourceSnapshot(resource),
        supersededBy: by.id,
        withdrawnVersionId: wasAuthoritative
          ? resource.publishedVersionId
          : null,
      }),
    );
    if (!(await this.links.find(by.id, resource.id, 'supersedes'))) {
      const link: KnowledgeRelationshipEntity = {
        id: uuidv7(),
        organizationId,
        fromResourceId: by.id,
        toResourceId: resource.id,
        toVersionId: null,
        type: 'supersedes',
        createdBy: actor,
        createdAt: now,
      };
      await this.links.insert(link);
      // Recorded on the replacement; the event's aggregate is this change's resource.
      await this.audit.record({
        organizationId,
        resourceId: by.id,
        action: 'relationship_added',
        actor,
        changes: this.linkChanges(link),
        at: now,
      });
      await this.events.emit(
        resourceEvent(resource, 'knowledge-relationship.added', {
          relationship: this.linkPayload(link),
        }),
      );
    }
    if (wasAuthoritative) {
      await this.schedules.withdrawPublished(resource, 'resource_superseded');
    }
    return resource;
  }

  private async recordLink(
    resource: KnowledgeResourceEntity,
    link: KnowledgeRelationshipEntity,
    action: 'relationship_added' | 'relationship_removed',
    now: Date,
  ): Promise<void> {
    await this.audit.record({
      organizationId: resource.organizationId,
      resourceId: resource.id,
      action,
      actor: this.access.actor(),
      changes: this.linkChanges(link),
      at: now,
    });
    await this.events.emit(
      resourceEvent(
        resource,
        action === 'relationship_added'
          ? 'knowledge-relationship.added'
          : 'knowledge-relationship.removed',
        { relationship: this.linkPayload(link) },
      ),
    );
  }

  private linkChanges(link: KnowledgeRelationshipEntity) {
    return {
      relationshipId: link.id,
      type: link.type,
      toResourceId: link.toResourceId,
      toVersionId: link.toVersionId,
    };
  }

  private linkPayload(link: KnowledgeRelationshipEntity) {
    return this.mapper.toRelationshipSnapshot(link);
  }

  /** The resources with these IDs that the caller may read, by ID. */
  private async readable(
    organizationId: string,
    ids: readonly string[],
  ): Promise<Map<string, KnowledgeResourceEntity>> {
    const resources = await this.store.resourcesByIds(organizationId, [
      ...new Set(ids),
    ]);
    return new Map(
      (await this.access.filterReadable(resources)).map((resource) => [
        resource.id,
        resource,
      ]),
    );
  }

  private touch(resource: KnowledgeResourceEntity): Date {
    const now = new Date();
    resource.version += 1;
    resource.updatedAt = now;
    return now;
  }
}
