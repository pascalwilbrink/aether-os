import { Injectable } from '@nestjs/common';

import {
  EpistemeEvents,
  Transactional,
  type ApiTypes,
  type Page,
} from '@episteme/core';

import { AUTHORITATIVE } from './domain/index.js';
import type {
  KnowledgeResourceEntity,
  KnowledgeVersionEntity,
} from './entities/index.js';
import { KnowledgeAccess } from './knowledge-access.service.js';
import { KnowledgeAudit } from './knowledge-audit.service.js';
import { resourceEvent } from './knowledge-events.js';
import { KnowledgeResourcesService } from './knowledge-resources.service.js';
import { notPublished } from './knowledge.errors.js';
import { KnowledgeMapper } from './knowledge.mapper.js';
import { KnowledgeStore } from './knowledge.store.js';

const ORGANIZATION = { projectId: null, departmentId: null };

/** The most versions one organization-wide request asks for again. */
export const MAX_REINDEX = 1000;

/**
 * Indexing as Episteme sees it (episteme/CLAUDE.md, Episteme and Seshat):
 * the published versions Seshat hasn't made searchable, and asking it to
 * index a resource, or the organization, again
 * (`knowledge-version.reindex-requested`). The version's `indexing` goes
 * back to `pending` until Seshat answers (`KnowledgeIndexingListener`).
 * Requests are audited and bump the resource's `version` (the event's
 * `aggregateVersion`), not its `updatedAt`: nothing about it changed.
 */
@Injectable()
export class KnowledgeIndexingService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly audit: KnowledgeAudit,
    private readonly events: EpistemeEvents,
    private readonly access: KnowledgeAccess,
    private readonly mapper: KnowledgeMapper,
    private readonly resources: KnowledgeResourcesService,
  ) {}

  @Transactional()
  async reindexResource(
    organizationId: string,
    resourceId: string,
    ifMatch: string | undefined,
  ): Promise<ApiTypes.KnowledgeResourceResponse> {
    const resource = await this.store.resource(
      organizationId,
      resourceId,
      true,
    );
    await this.access.assertOn(resource, 'read');
    await this.access.assertOn(resource, 'govern');
    await this.access.assertWritable(resource, ifMatch);
    if (
      !resource.publishedVersionId ||
      !AUTHORITATIVE.includes(resource.status)
    ) {
      throw notPublished();
    }
    const version = await this.store.findVersionForUpdate(
      organizationId,
      resourceId,
      resource.publishedVersionId,
    );
    await this.request(resource, version!, new Date());
    return this.resources.presentOne(resource);
  }

  @Transactional()
  async reindexOrganization(
    organizationId: string,
    request: ApiTypes.KnowledgeReindexRequest | undefined,
  ): Promise<ApiTypes.KnowledgeReindexResponse> {
    this.access.assertCan(ORGANIZATION, 'govern');
    await this.access.assertOwnerWritable(organizationId, ORGANIZATION);
    const found = await this.store.versionsToReindex(
      organizationId,
      request?.only ?? 'failed',
      MAX_REINDEX + 1,
    );
    const now = new Date();
    const chosen = found.slice(0, MAX_REINDEX);
    for (const { resource, version } of chosen) {
      await this.request(resource, version, now);
    }
    return { requested: chosen.length, truncated: found.length > MAX_REINDEX };
  }

  async listIndexing(
    organizationId: string,
    query: ApiTypes.ListKnowledgeIndexingData['query'],
  ): Promise<Page<ApiTypes.KnowledgeIndexingEntry>> {
    this.access.assertCan(ORGANIZATION, 'govern');
    const page = await this.store.pageIndexing(
      organizationId,
      query?.status ?? 'failed',
      { limit: query?.limit, cursor: query?.cursor },
    );
    return {
      items: page.items.map(({ resource, version }) =>
        this.mapper.toIndexingEntry(resource, version),
      ),
      nextCursor: page.nextCursor,
    };
  }

  /** `pending` again, audited, and the event Seshat indexes it anew on. */
  private async request(
    resource: KnowledgeResourceEntity,
    version: KnowledgeVersionEntity,
    now: Date,
  ): Promise<void> {
    const from = version.indexingStatus;
    Object.assign(version, {
      indexingStatus: 'pending',
      indexingError: null,
      indexingRequestedAt: now,
      indexingUpdatedAt: now,
    });
    await this.store.saveVersion(version);
    resource.version += 1;
    await this.store.saveResource(resource);
    await this.audit.record({
      organizationId: resource.organizationId,
      resourceId: resource.id,
      versionId: version.id,
      action: 'reindex_requested',
      actor: this.access.actor(),
      changes: { indexing: { from, to: 'pending' } },
      at: now,
    });
    await this.events.emit(
      resourceEvent(resource, 'knowledge-version.reindex-requested', {
        resource: this.mapper.toResourceSnapshot(resource),
        version: this.mapper.toVersionSnapshot(version),
      }),
    );
  }
}
