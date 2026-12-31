import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  LessThanOrEqual,
  type Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  cursorBinding,
  decodeCursor,
  encodeCursor,
  findPage,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@episteme/core';

import {
  ConceptLookupMissEntity,
  KnowledgeAttachmentEntity,
  KnowledgeFileDeletionEntity,
  KnowledgeRelationshipEntity,
  KnowledgeResourceEntity,
  KnowledgeReviewEntity,
  KnowledgeVersionEntity,
} from './entities/index.js';
import type { Readable } from './knowledge-access.service.js';

export interface ResourceFilters {
  /** The projects whose resources the caller may read, and whether the organization's and departments'. */
  readable: Readable;
  owner?: 'organization' | 'project' | 'department';
  projectId?: string;
  departmentId?: string;
  knowledgeType?: ApiTypes.KnowledgeType;
  status?: ApiTypes.KnowledgeResourceStatus;
  scope?: { type: ApiTypes.KnowledgeScopeType; id: string };
  stewardPersonId?: string;
  tag?: string;
  /** In this category or one of its children. */
  categoryId?: string;
  q?: string;
}

export type { Readable };

/** A published concept: its resource and its published version. */
export interface PublishedConcept {
  resource: KnowledgeResourceEntity;
  version: KnowledgeVersionEntity;
}

/**
 * Resources, their versions and reviews in the database, for this module's
 * services: loading (and locking) them within an organization, saving,
 * paging. Permissions are the callers'.
 */
@Injectable()
export class KnowledgeStore {
  constructor(
    @InjectRepository(KnowledgeResourceEntity)
    private readonly resources: Repository<KnowledgeResourceEntity>,
    @InjectRepository(KnowledgeVersionEntity)
    private readonly versions: Repository<KnowledgeVersionEntity>,
    @InjectRepository(KnowledgeReviewEntity)
    private readonly reviews: Repository<KnowledgeReviewEntity>,
    @InjectRepository(ConceptLookupMissEntity)
    private readonly misses: Repository<ConceptLookupMissEntity>,
    @InjectRepository(KnowledgeAttachmentEntity)
    private readonly attachments: Repository<KnowledgeAttachmentEntity>,
  ) {}

  /** 404 unless it's in the organization; `lock` takes it `FOR UPDATE`. */
  async resource(
    organizationId: string,
    resourceId: string,
    lock = false,
  ): Promise<KnowledgeResourceEntity> {
    const entity = await this.resources.findOne({
      where: { id: resourceId, organizationId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(`Resource ${resourceId} not found`);
    }
    return entity;
  }

  /** The organization's resources with these IDs (any missing are left out). */
  resourcesByIds(
    organizationId: string,
    ids: readonly string[],
  ): Promise<KnowledgeResourceEntity[]> {
    return ids.length === 0
      ? Promise.resolve([])
      : this.resources.findBy({ organizationId, id: In([...ids]) });
  }

  /** The resource, or null when it isn't one of the organization's; `lock` takes it `FOR UPDATE`. */
  findResource(
    organizationId: string,
    resourceId: string,
    lock = false,
  ): Promise<KnowledgeResourceEntity | null> {
    return this.resources.findOne({
      where: { id: resourceId, organizationId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }

  /** The version, locked, or null when it isn't one of the resource (in the organization). */
  async findVersionForUpdate(
    organizationId: string,
    resourceId: string,
    versionId: string,
  ): Promise<KnowledgeVersionEntity | null> {
    return this.versions.findOne({
      where: { id: versionId, resourceId, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /** 404 unless it's a version of the resource (in the organization). */
  async version(
    organizationId: string,
    resourceId: string,
    versionId: string,
  ): Promise<KnowledgeVersionEntity> {
    const entity = await this.versions.findOneBy({
      id: versionId,
      resourceId,
      organizationId,
    });
    if (!entity) {
      throw new NotFoundException(`Version ${versionId} not found`);
    }
    return entity;
  }

  /** A version of the resource, or null. */
  findVersion(
    resourceId: string,
    versionId: string,
  ): Promise<KnowledgeVersionEntity | null> {
    return this.versions.findOneBy({ id: versionId, resourceId });
  }

  versionsByIds(ids: readonly string[]): Promise<KnowledgeVersionEntity[]> {
    return ids.length === 0
      ? Promise.resolve([])
      : this.versions.findBy({ id: In([...ids]) });
  }

  /** The resource's versions in a state (e.g. its approved ones). */
  versionsIn(
    resourceId: string,
    states: KnowledgeVersionEntity['state'][],
  ): Promise<KnowledgeVersionEntity[]> {
    return this.versions.findBy({ resourceId, state: In(states) });
  }

  /** Whether any of the resource's versions was ever published. */
  wasPublished(resourceId: string): Promise<boolean> {
    return this.versions
      .createQueryBuilder('version')
      .where('version.resource_id = :resourceId', { resourceId })
      .andWhere('version.published_at IS NOT NULL')
      .getExists();
  }

  async insertResource(entity: KnowledgeResourceEntity): Promise<void> {
    await this.resources.insert(entity);
  }

  async saveResource(entity: KnowledgeResourceEntity): Promise<void> {
    await this.resources.save(entity);
  }

  async insertVersion(entity: KnowledgeVersionEntity): Promise<void> {
    await this.versions.insert(entity);
  }

  async saveVersion(entity: KnowledgeVersionEntity): Promise<void> {
    await this.versions.save(entity);
  }

  /**
   * The resource with its versions, reviews, attachments and links
   * (never-published resources only); files no attachment refers to any
   * more are queued for deletion in Loculus.
   */
  async deleteResource(resourceId: string): Promise<void> {
    const attachments = await this.attachments.findBy({ resourceId });
    await this.attachments.delete({ resourceId });
    await this.queueUnusedFiles(attachments);
    await this.resources.manager
      .createQueryBuilder()
      .delete()
      .from(KnowledgeRelationshipEntity)
      .where('from_resource_id = :resourceId OR to_resource_id = :resourceId', {
        resourceId,
      })
      .execute();
    await this.reviews.delete({ resourceId });
    await this.versions.delete({ resourceId });
    await this.resources.delete({ id: resourceId });
  }

  // ---------- attachments ----------

  /** The version's attachments, oldest first. */
  attachmentsOf(versionId: string): Promise<KnowledgeAttachmentEntity[]> {
    return this.attachments.find({
      where: { versionId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  /** The version's attachments that are ready, as the checksum covers them. */
  async readyFiles(
    versionId: string,
  ): Promise<{ fileName: string; sha256: string }[]> {
    return (await this.attachmentsOf(versionId)).filter(
      (attachment) => attachment.status === 'ready',
    );
  }

  /** 404 unless it's an attachment of the version. */
  async attachment(
    versionId: string,
    attachmentId: string,
  ): Promise<KnowledgeAttachmentEntity> {
    const entity = await this.attachments.findOneBy({
      id: attachmentId,
      versionId,
    });
    if (!entity) {
      throw new NotFoundException(`Attachment ${attachmentId} not found`);
    }
    return entity;
  }

  async insertAttachment(entity: KnowledgeAttachmentEntity): Promise<void> {
    await this.attachments.insert(entity);
  }

  async saveAttachment(entity: KnowledgeAttachmentEntity): Promise<void> {
    await this.attachments.save(entity);
  }

  async deleteAttachment(id: string): Promise<void> {
    await this.attachments.delete({ id });
  }

  /** The resource's attachments, all of its versions'. */
  attachmentsOfResource(
    resourceId: string,
  ): Promise<KnowledgeAttachmentEntity[]> {
    return this.attachments.findBy({ resourceId });
  }

  async deleteAttachmentsOfResource(resourceId: string): Promise<void> {
    await this.attachments.delete({ resourceId });
  }

  /**
   * Queues every file attached to a project's resources, before a
   * project's purge deletes their rows (docs/deletion.md): they're the
   * organization's files in Loculus, which only deletes a project's own.
   */
  async queueProjectFiles(projectId: string): Promise<void> {
    await this.resources.manager.query(
      `INSERT INTO knowledge_file_deletions
              (file_id, organization_id, requested_at, attempts, last_error, next_attempt_at)
       SELECT DISTINCT a.file_id, a.organization_id, now(), 0, NULL, now()
         FROM knowledge_attachments a
         JOIN knowledge_resources r ON r.id = a.resource_id
        WHERE r.project_id = $1
       ON CONFLICT (file_id) DO NOTHING`,
      [projectId],
    );
  }

  /**
   * Queues the files of these (removed) attachments that no attachment
   * refers to any more, for `KnowledgeFileSweeper` to delete in Loculus.
   */
  async queueUnusedFiles(
    removed: readonly { fileId: string; organizationId: string }[],
  ): Promise<void> {
    const now = new Date();
    const seen = new Set<string>();
    for (const { fileId, organizationId } of removed) {
      if (seen.has(fileId)) continue;
      seen.add(fileId);
      if (await this.attachments.existsBy({ fileId })) continue;
      await this.resources.manager
        .createQueryBuilder()
        .insert()
        .into(KnowledgeFileDeletionEntity)
        .values({
          fileId,
          organizationId,
          requestedAt: now,
          attempts: 0,
          lastError: null,
          nextAttemptAt: now,
        })
        .orIgnore()
        .execute();
    }
  }

  /**
   * A new draft starts with the ready attachments of the version it's based
   * on, sharing their files; returns the copies.
   */
  async copyAttachments(
    from: KnowledgeVersionEntity,
    to: KnowledgeVersionEntity,
  ): Promise<KnowledgeAttachmentEntity[]> {
    const ready = (await this.attachmentsOf(from.id)).filter(
      (attachment) => attachment.status === 'ready',
    );
    const copies = ready.map((attachment) => ({
      ...attachment,
      id: uuidv7(),
      versionId: to.id,
      createdAt: to.createdAt,
    }));
    if (copies.length > 0) await this.attachments.insert(copies);
    return copies;
  }

  /** Up to `limit` files waiting to be deleted in Loculus whose turn it is. */
  dueFileDeletions(
    now: Date,
    limit: number,
  ): Promise<KnowledgeFileDeletionEntity[]> {
    return this.resources.manager.find(KnowledgeFileDeletionEntity, {
      where: { nextAttemptAt: LessThanOrEqual(now) },
      order: { nextAttemptAt: 'ASC' },
      take: limit,
    });
  }

  async deleteFileDeletion(fileId: string): Promise<void> {
    await this.resources.manager.delete(KnowledgeFileDeletionEntity, {
      fileId,
    });
  }

  async saveFileDeletion(entity: KnowledgeFileDeletionEntity): Promise<void> {
    await this.resources.manager.save(KnowledgeFileDeletionEntity, entity);
  }

  // ---------- schedules ----------

  /**
   * Up to `limit` resources whose review or expiry is due at `now`, locked
   * (`SKIP LOCKED`, so instances share the work).
   */
  dueResources(now: Date, limit: number): Promise<KnowledgeResourceEntity[]> {
    return this.resources
      .createQueryBuilder('resource')
      .where(
        `(resource.status = 'active' AND resource.review_due_at <= :now)
         OR (resource.status IN ('active', 'under_review') AND resource.expires_at <= :now)`,
        { now },
      )
      .orderBy('resource.id')
      .limit(limit)
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .getMany();
  }

  /** The version's open review, if any, locked. */
  openReview(versionId: string): Promise<KnowledgeReviewEntity | null> {
    return this.reviews.findOne({
      where: { versionId, state: 'open' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /** How many times the version was submitted. */
  reviewCount(versionId: string): Promise<number> {
    return this.reviews.countBy({ versionId });
  }

  async insertReview(entity: KnowledgeReviewEntity): Promise<void> {
    await this.reviews.insert(entity);
  }

  async saveReview(entity: KnowledgeReviewEntity): Promise<void> {
    await this.reviews.save(entity);
  }

  pageVersions(
    organizationId: string,
    resourceId: string,
    page: PageRequest,
  ): Promise<Page<KnowledgeVersionEntity>> {
    return findPage(
      this.versions,
      {
        where: { organizationId, resourceId },
        sortBy: 'number',
        direction: 'DESC',
      },
      page,
    );
  }

  pageReviews(
    organizationId: string,
    versionId: string,
    page: PageRequest,
  ): Promise<Page<KnowledgeReviewEntity>> {
    return findPage(
      this.reviews,
      {
        where: { organizationId, versionId },
        sortBy: 'requestedAt',
        direction: 'DESC',
      },
      page,
    );
  }

  /**
   * The organization's resources, most recently updated first, filtered on
   * their metadata (scopes and stewards by `jsonb` containment).
   */
  async pageResources(
    organizationId: string,
    filters: ResourceFilters,
    page: { limit?: number; cursor?: string },
  ): Promise<Page<KnowledgeResourceEntity>> {
    const limit = page.limit ?? 50;
    const binding = cursorBinding({
      sort: 'updatedAt',
      direction: 'DESC',
      filters: { organizationId, ...filters },
    });
    const { readable, ...rest } = filters;
    const query = this.resources
      .createQueryBuilder('resource')
      .where('resource.organization_id = :organizationId', { organizationId });
    onlyReadable(query, readable);
    if (rest.owner === 'organization') {
      query.andWhere(
        'resource.project_id IS NULL AND resource.department_id IS NULL',
      );
    } else if (rest.owner === 'project') {
      query.andWhere('resource.project_id IS NOT NULL');
    } else if (rest.owner === 'department') {
      query.andWhere('resource.department_id IS NOT NULL');
    }
    if (rest.projectId) {
      query.andWhere('resource.project_id = :ownerProject', {
        ownerProject: rest.projectId,
      });
    }
    if (rest.departmentId) {
      query.andWhere('resource.department_id = :ownerDepartment', {
        ownerDepartment: rest.departmentId,
      });
    }
    if (filters.knowledgeType) {
      query.andWhere('resource.knowledge_type = :type', {
        type: filters.knowledgeType,
      });
    }
    if (filters.status) {
      query.andWhere('resource.status = :status', { status: filters.status });
    } else {
      query.andWhere(`resource.status <> 'archived'`);
    }
    if (filters.scope) {
      query.andWhere('resource.scopes @> :scope::jsonb', {
        scope: JSON.stringify([filters.scope]),
      });
    }
    if (filters.stewardPersonId) {
      query.andWhere('resource.stewards @> :steward::jsonb', {
        steward: JSON.stringify([{ personId: filters.stewardPersonId }]),
      });
    }
    if (filters.tag) {
      query.andWhere(':tag = ANY(resource.tags)', {
        tag: filters.tag.toLowerCase(),
      });
    }
    if (filters.categoryId) {
      query.andWhere(
        `resource.category_id IN (SELECT category.id FROM knowledge_categories category
          WHERE category.organization_id = :organizationId
            AND (category.id = :categoryId OR category.parent_id = :categoryId))`,
        { categoryId: filters.categoryId },
      );
    }
    if (filters.q) {
      query.andWhere(`resource.title ILIKE :q ESCAPE '\\'`, {
        q: `%${filters.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      });
    }
    if (page.cursor) {
      const position = decodeCursor(page.cursor, binding);
      query.andWhere('(resource.updated_at, resource.id) < (:key, :id)', {
        key: new Date(position.key),
        id: position.id,
      });
    }
    const rows = await query
      .orderBy('resource.updated_at', 'DESC')
      .addOrderBy('resource.id', 'DESC')
      .limit(limit + 1)
      .getMany();
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ key: last.updatedAt, id: last.id }, binding)
          : null,
    };
  }

  // ---------- indexing ----------

  /**
   * Authoritative published versions (their resource `active` or
   * `under_review`) whose indexing is in `status`, the longest waiting
   * first, with their resources.
   */
  async pageIndexing(
    organizationId: string,
    status: 'failed' | 'pending',
    page: { limit?: number; cursor?: string },
  ): Promise<
    Page<{ resource: KnowledgeResourceEntity; version: KnowledgeVersionEntity }>
  > {
    const limit = page.limit ?? 50;
    const binding = cursorBinding({
      sort: 'indexingUpdatedAt',
      direction: 'ASC',
      filters: { organizationId, status },
    });
    const query = this.authoritativeVersions(organizationId).andWhere(
      'version.indexing_status = :status',
      { status },
    );
    if (page.cursor) {
      const position = decodeCursor(page.cursor, binding);
      query.andWhere(
        '(version.indexing_updated_at, version.id) > (:key, :id)',
        {
          key: new Date(position.key),
          id: position.id,
        },
      );
    }
    const rows = await query
      .orderBy('version.indexing_updated_at', 'ASC')
      .addOrderBy('version.id', 'ASC')
      .limit(limit + 1)
      .getMany();
    const versions = rows.slice(0, limit);
    const last = versions.at(-1);
    return {
      items: await this.withResources(organizationId, versions),
      nextCursor:
        rows.length > limit && last?.indexingUpdatedAt
          ? encodeCursor({ key: last.indexingUpdatedAt, id: last.id }, binding)
          : null,
    };
  }

  /**
   * Authoritative published versions to index again, locked: those whose
   * indexing failed, or all; the oldest answers first, at most `limit`.
   */
  async versionsToReindex(
    organizationId: string,
    only: 'failed' | 'all',
    limit: number,
  ): Promise<
    { resource: KnowledgeResourceEntity; version: KnowledgeVersionEntity }[]
  > {
    const query = this.authoritativeVersions(organizationId);
    if (only === 'failed') {
      query.andWhere(`version.indexing_status = 'failed'`);
    }
    const versions = await query
      .orderBy('version.indexing_updated_at', 'ASC', 'NULLS FIRST')
      .addOrderBy('version.id', 'ASC')
      .limit(limit)
      .setLock('pessimistic_write')
      .getMany();
    return this.withResources(organizationId, versions);
  }

  private authoritativeVersions(
    organizationId: string,
  ): SelectQueryBuilder<KnowledgeVersionEntity> {
    return this.versions
      .createQueryBuilder('version')
      .innerJoin(
        KnowledgeResourceEntity,
        'resource',
        'resource.published_version_id = version.id',
      )
      .where('version.organization_id = :organizationId', { organizationId })
      .andWhere(`resource.status IN ('active', 'under_review')`);
  }

  private async withResources(
    organizationId: string,
    versions: KnowledgeVersionEntity[],
  ): Promise<
    { resource: KnowledgeResourceEntity; version: KnowledgeVersionEntity }[]
  > {
    const resources = new Map(
      (
        await this.resourcesByIds(
          organizationId,
          versions.map((version) => version.resourceId),
        )
      ).map((resource) => [resource.id, resource]),
    );
    return versions.flatMap((version) => {
      const resource = resources.get(version.resourceId);
      return resource ? [{ resource, version }] : [];
    });
  }

  // ---------- concepts ----------

  /** Published concepts (not archived) of the organization, by resource ID, with their published versions. */
  async publishedConcepts(
    organizationId: string,
    resourceIds: readonly string[],
  ): Promise<PublishedConcept[]> {
    if (resourceIds.length === 0) return [];
    return this.withPublished(
      this.conceptsQuery(organizationId).andWhere(
        'resource.id IN (:...resourceIds)',
        { resourceIds: [...resourceIds] },
      ),
    );
  }

  /** Published concepts whose published version names the concept in a field (`broader`, `related`). */
  conceptsNaming(
    organizationId: string,
    resourceId: string,
    field: 'broader' | 'related',
    readable?: Readable,
  ): Promise<PublishedConcept[]> {
    const query = this.conceptsQuery(organizationId).andWhere(
      `version.fields -> '${field}' @> :named::jsonb`,
      { named: JSON.stringify([resourceId]) },
    );
    if (readable) onlyReadable(query, readable);
    return this.withPublished(query.orderBy('resource.title', 'ASC'));
  }

  /** Concepts of the owner with the same preferred label (normalized), other than this one, published or open. */
  async conceptsLabelled(
    organizationId: string,
    owner: { projectId: string | null; departmentId: string | null },
    label: string,
    exceptResourceId: string,
  ): Promise<KnowledgeResourceEntity[]> {
    const query = this.resources
      .createQueryBuilder('resource')
      .innerJoin(
        KnowledgeVersionEntity,
        'version',
        'version.id = resource.published_version_id',
      )
      .where('resource.organization_id = :organizationId', { organizationId })
      .andWhere(`resource.knowledge_type = 'concept'`)
      .andWhere(`resource.status IN ('active', 'under_review')`)
      .andWhere('resource.id <> :exceptResourceId', { exceptResourceId })
      .andWhere('version.labels[1] = :label', { label });
    query.andWhere(
      owner.projectId
        ? 'resource.project_id = :ownerProject'
        : 'resource.project_id IS NULL',
      { ownerProject: owner.projectId },
    );
    query.andWhere(
      owner.departmentId
        ? 'resource.department_id = :ownerDepartment'
        : 'resource.department_id IS NULL',
      { ownerDepartment: owner.departmentId },
    );
    return query.getMany();
  }

  /** The preferred labels (normalized) among these that the owner's published concepts have. */
  async conceptsLabelledAny(
    organizationId: string,
    owner: { projectId: string | null; departmentId: string | null },
    labels: readonly string[],
  ): Promise<Set<string>> {
    if (labels.length === 0) return new Set();
    const query = this.conceptsQuery(organizationId)
      .andWhere('version.labels[1] IN (:...labels)', {
        labels: [...new Set(labels)],
      })
      .andWhere(
        owner.projectId
          ? 'resource.project_id = :p'
          : 'resource.project_id IS NULL',
        {
          p: owner.projectId,
        },
      )
      .andWhere(
        owner.departmentId
          ? 'resource.department_id = :d'
          : 'resource.department_id IS NULL',
        { d: owner.departmentId },
      );
    const found = await this.withPublished(query);
    return new Set(
      found.flatMap(({ version }) =>
        version.labels?.[0] ? [version.labels[0]] : [],
      ),
    );
  }

  /** Readable published concepts with any of these lookup labels (at most `limit`). */
  conceptsWithLabel(
    organizationId: string,
    label: string,
    readable: Readable,
    limit: number,
  ): Promise<PublishedConcept[]> {
    const query = this.conceptsQuery(organizationId).andWhere(
      ':label = ANY(version.labels)',
      { label },
    );
    onlyReadable(query, readable);
    return this.withPublished(
      query.orderBy('resource.title', 'ASC').limit(limit),
    );
  }

  /** Readable published concepts, a page at a time, by preferred label. */
  async pageConcepts(
    organizationId: string,
    readable: Readable,
    page: { limit?: number; cursor?: string },
  ): Promise<Page<PublishedConcept>> {
    const limit = page.limit ?? 50;
    const binding = cursorBinding({
      sort: 'prefLabel',
      direction: 'ASC',
      filters: { organizationId, readable },
    });
    const key = `lower(version.fields ->> 'prefLabel') COLLATE "C"`;
    const query = this.conceptsQuery(organizationId);
    onlyReadable(query, readable);
    if (page.cursor) {
      const position = decodeCursor(page.cursor, binding);
      query.andWhere(`(${key}, resource.id) > (:key, :id)`, {
        key: String(position.key),
        id: position.id,
      });
    }
    query
      .orderBy(key, 'ASC')
      .addOrderBy('resource.id', 'ASC')
      .limit(limit + 1);
    const rows = await this.withPublished(query);
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > limit && last
          ? encodeCursor(
              {
                key: (last.version.fields?.prefLabel ?? '').toLowerCase(),
                id: last.resource.id,
              },
              binding,
            )
          : null,
    };
  }

  /** Every readable published concept, by preferred label, at most `limit`. */
  readableConcepts(
    organizationId: string,
    readable: Readable,
    limit: number,
  ): Promise<PublishedConcept[]> {
    const query = this.conceptsQuery(organizationId);
    onlyReadable(query, readable);
    return this.withPublished(
      query
        .orderBy(`lower(version.fields ->> 'prefLabel') COLLATE "C"`, 'ASC')
        .addOrderBy('resource.id', 'ASC')
        .limit(limit),
    );
  }

  /** Whether any published concept of the organization has this lookup label. */
  async anyConceptWithLabel(
    organizationId: string,
    label: string,
  ): Promise<boolean> {
    return this.conceptsQuery(organizationId)
      .andWhere(':label = ANY(version.labels)', { label })
      .getExists();
  }

  /** Counts a lookup that matched nothing, per organization, label and project. */
  async recordMiss(miss: {
    organizationId: string;
    label: string;
    term: string;
    projectId: string | null;
    at: Date;
  }): Promise<void> {
    await this.misses.query(
      `INSERT INTO concept_lookup_misses
         (id, organization_id, label, term, project_id, count, first_seen_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, 1, $6, $6)
       ON CONFLICT (organization_id, label, project_id)
       DO UPDATE SET count = concept_lookup_misses.count + 1,
                     term = EXCLUDED.term,
                     last_seen_at = EXCLUDED.last_seen_at`,
      [
        uuidv7(),
        miss.organizationId,
        miss.label,
        miss.term,
        miss.projectId,
        miss.at,
      ],
    );
  }

  /**
   * The most counted misses seen since `since`, in readable projects (and
   * outside any when the organization's are readable), leaving out labels a
   * published concept of the organization has now.
   */
  async conceptMisses(
    organizationId: string,
    readable: Readable,
    filter: { projectId?: string; since: Date; limit: number },
  ): Promise<ConceptLookupMissEntity[]> {
    const query = this.misses
      .createQueryBuilder('miss')
      .where('miss.organization_id = :organizationId', { organizationId })
      .andWhere('miss.last_seen_at >= :since', { since: filter.since })
      .andWhere(
        `NOT EXISTS (
          SELECT 1 FROM knowledge_resources resource
          JOIN knowledge_versions version ON version.id = resource.published_version_id
          WHERE resource.organization_id = miss.organization_id
            AND resource.knowledge_type = 'concept'
            AND resource.status IN ('active', 'under_review')
            AND miss.label = ANY(version.labels))`,
      );
    if (filter.projectId) {
      query.andWhere('miss.project_id = :projectId', {
        projectId: filter.projectId,
      });
    }
    const projects = readable.projects;
    const projectClause =
      projects === 'all'
        ? 'miss.project_id IS NOT NULL'
        : projects.length > 0
          ? 'miss.project_id IN (:...readableProjects)'
          : 'FALSE';
    query.andWhere(
      `(${projectClause}${readable.organization ? ' OR miss.project_id IS NULL' : ''})`,
      projects === 'all' ? {} : { readableProjects: projects },
    );
    return query
      .orderBy('miss.count', 'DESC')
      .addOrderBy('miss.last_seen_at', 'DESC')
      .limit(filter.limit)
      .getMany();
  }

  /** The organization's current concepts (active or under review), joined to their published versions as `version`. */
  private conceptsQuery(
    organizationId: string,
  ): SelectQueryBuilder<KnowledgeResourceEntity> {
    return (
      this.resources
        .createQueryBuilder('resource')
        .innerJoin(
          KnowledgeVersionEntity,
          'version',
          'version.id = resource.published_version_id',
        )
        .where('resource.organization_id = :organizationId', { organizationId })
        .andWhere(`resource.knowledge_type = 'concept'`)
        // Authoritative only: an expired or superseded concept keeps its
        // published version, readable, but isn't current.
        .andWhere(`resource.status IN ('active', 'under_review')`)
    );
  }

  /** The query's resources, each with its published version. */
  private async withPublished(
    query: SelectQueryBuilder<KnowledgeResourceEntity>,
  ): Promise<PublishedConcept[]> {
    const resources = await query.getMany();
    const versions = new Map(
      (
        await this.versionsByIds(
          resources.map((resource) => resource.publishedVersionId!),
        )
      ).map((version) => [version.id, version]),
    );
    return resources.flatMap((resource) => {
      const version = versions.get(resource.publishedVersionId!);
      return version ? [{ resource, version }] : [];
    });
  }
}

/** Keeps the query to resources the caller may read. */
function onlyReadable(
  query: SelectQueryBuilder<KnowledgeResourceEntity>,
  readable: Readable,
): void {
  const projects = readable.projects;
  const projectClause =
    projects === 'all'
      ? 'resource.project_id IS NOT NULL'
      : projects.length > 0
        ? 'resource.project_id IN (:...readableProjects)'
        : 'FALSE';
  query.andWhere(
    `(${projectClause}${readable.organization ? ' OR resource.project_id IS NULL' : ''})`,
    projects === 'all' ? {} : { readableProjects: projects },
  );
  // Restricted resources: only those open to the caller, or in projects it governs.
  if (readable.audience !== 'all') {
    const governed = readable.governedProjects;
    query.andWhere(
      `(NOT resource.restricted OR resource.audience && :audience::text[]${
        governed.length > 0
          ? ' OR resource.project_id IN (:...governedProjects)'
          : ''
      })`,
      { audience: readable.audience, governedProjects: governed },
    );
  }
}
