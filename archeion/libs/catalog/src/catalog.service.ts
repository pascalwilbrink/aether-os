import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, type Repository } from 'typeorm';

import {
  AccessControl,
  ArcheionEvents,
  assertIfMatch,
  cursorBinding,
  decodeCursor,
  encodeCursor,
  isUniqueViolation,
  Transactional,
  type ApiTypes,
  type ArcheionEventType,
  type Page,
  type PageRequest,
} from '@archeion/core';
import { TenancyService } from '@archeion/tenancy';

import { CatalogItemEntity } from './catalog-item.entity.js';
import { CATALOG_KINDS, type CatalogKind } from './catalog-kind.js';
import {
  CatalogMapper,
  type ItemResponse,
  type NewItem,
} from './catalog.mapper.js';
import {
  CatalogArchivedError,
  CatalogNameTakenError,
} from './catalog.errors.js';
import { CatalogShareRecords } from './catalog-share-records.service.js';
import { isShared, SHARED_CATALOG } from './shared-catalog.js';

export interface ItemFilters {
  status: 'active' | 'archived' | 'all';
  name?: string;
  category?: string;
  tag?: string;
  q?: string;
  type?: ApiTypes.TemplateType;
}

export interface ItemChanges {
  displayName: string;
  description: string;
  category: string | null;
  tags: string[];
}

/**
 * Templates and starter kits (one table, `kind` apart). The routes check
 * the permissions; writes need an active organization (Polis). Every change
 * bumps the item's `version` and publishes an event in its transaction.
 */
@Injectable()
export class CatalogService {
  constructor(
    @InjectRepository(CatalogItemEntity)
    private readonly items: Repository<CatalogItemEntity>,
    private readonly mapper: CatalogMapper,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly events: ArcheionEvents,
    private readonly shares: CatalogShareRecords,
  ) {}

  @Transactional()
  async create(
    kind: CatalogKind,
    organizationId: string,
    dto: NewItem,
  ): Promise<ItemResponse> {
    await this.assertAcceptsWrites(organizationId);
    const entity = this.mapper.toItemEntity(
      kind,
      dto,
      organizationId,
      this.access.principal().sub,
      new Date(),
    );
    try {
      await this.items.insert(entity);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new CatalogNameTakenError(CATALOG_KINDS[kind].label, dto.name);
      }
      throw error;
    }
    const id = idField(kind);
    await this.emit(entity, 'created', {
      [id]: entity.id,
      name: entity.name,
      ...(kind === 'template' ? { type: entity.type } : {}),
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
    });
    return this.mapper.toItemResponse(entity);
  }

  /** Newest first, keyset-paginated, the cursor bound to the filters. */
  async list(
    kind: CatalogKind,
    organizationId: string,
    filters: ItemFilters,
    page: PageRequest,
  ): Promise<Page<ItemResponse>> {
    const binding = cursorBinding({
      sort: 'createdAt',
      direction: 'DESC',
      filters: { organizationId, kind, ...filters },
    });
    const query = this.items
      .createQueryBuilder('item')
      .where('item.organizationId = :organizationId', { organizationId })
      .andWhere('item.kind = :kind', { kind });
    if (filters.status !== 'all') {
      query.andWhere('item.status = :status', { status: filters.status });
    }
    if (filters.name) {
      query.andWhere('item.name = :name', { name: filters.name });
    }
    if (filters.category) {
      query.andWhere('item.category = :category', {
        category: filters.category,
      });
    }
    if (filters.tag) {
      query.andWhere(':tag = ANY(item.tags)', { tag: filters.tag });
    }
    if (filters.type && kind === 'template') {
      query.andWhere('item.type = :type', { type: filters.type });
    }
    if (filters.q) {
      const words = filters.q.trim().split(/\s+/).filter(Boolean).slice(0, 10);
      words.forEach((word, index) => {
        query.andWhere(
          new Brackets((any) =>
            any
              .where(`item.name ILIKE :w${index} ESCAPE '\\'`)
              .orWhere(`item.displayName ILIKE :w${index} ESCAPE '\\'`)
              .orWhere(`item.description ILIKE :w${index} ESCAPE '\\'`),
          ),
          { [`w${index}`]: `%${word.replace(/[\\%_]/g, '\\$&')}%` },
        );
      });
    }
    if (page.cursor) {
      const position = decodeCursor(page.cursor, binding);
      query.andWhere(
        new Brackets((after) =>
          after
            .where('item.createdAt < :key')
            .orWhere('(item.createdAt = :key AND item.id < :id)'),
        ),
        { key: new Date(position.key), id: position.id },
      );
    }
    const rows = await query
      .orderBy('item.createdAt', 'DESC')
      .addOrderBy('item.id', 'DESC')
      .take(page.limit + 1)
      .getMany();
    const items = rows.slice(0, page.limit);
    const last = items.at(-1);
    return {
      items: items.map((item) => this.mapper.toItemResponse(item)),
      nextCursor:
        rows.length > page.limit && last
          ? encodeCursor({ key: last.createdAt, id: last.id }, binding)
          : null,
    };
  }

  async findById(
    kind: CatalogKind,
    organizationId: string,
    id: string,
  ): Promise<ItemResponse> {
    return this.mapper.toItemResponse(
      await this.load(kind, organizationId, id),
    );
  }

  @Transactional()
  async update(
    kind: CatalogKind,
    organizationId: string,
    id: string,
    changes: ItemChanges,
  ): Promise<ItemResponse> {
    const entity = await this.lockForChange(kind, organizationId, id);
    assertIfMatch(entity.version, `${CATALOG_KINDS[kind].label} ${id}`);
    Object.assign(entity, changes);
    await this.recordChange(entity);
    await this.emit(entity, 'updated', {
      [idField(kind)]: entity.id,
      name: entity.name,
    });
    return this.mapper.toItemResponse(entity);
  }

  /** Archiving is final and idempotent. */
  @Transactional()
  async archive(
    kind: CatalogKind,
    organizationId: string,
    id: string,
  ): Promise<ItemResponse> {
    const entity = await this.load(kind, organizationId, id, true);
    assertIfMatch(entity.version, `${CATALOG_KINDS[kind].label} ${id}`);
    if (entity.status === 'archived') {
      return this.mapper.toItemResponse(entity);
    }
    await this.assertAcceptsWrites(organizationId);
    entity.status = 'archived';
    await this.recordChange(entity);
    await this.emit(entity, 'archived', {
      [idField(kind)]: entity.id,
      name: entity.name,
    });
    return this.mapper.toItemResponse(entity);
  }

  /** For reads of its versions: 404 unless it's the organization's, of this kind. */
  async assertExists(
    kind: CatalogKind,
    organizationId: string,
    id: string,
  ): Promise<CatalogItemEntity> {
    return this.load(kind, organizationId, id);
  }

  /**
   * The active template or kit a reference's name finds for an
   * organization: its own, else one another organization shared with it
   * and it accepted (unless `viaShares` is false: resolving a shared kit's
   * dependencies in its owner's catalog), else the shared catalog's (a
   * shared kit's dependencies only the shared catalog's); null when none
   * has one.
   */
  async findOffered(
    kind: CatalogKind,
    organizationId: string,
    name: string,
    viaShares = true,
  ): Promise<CatalogItemEntity | null> {
    const own = await this.findActiveByName(kind, organizationId, name);
    if (own || isShared(organizationId)) return own;
    if (viaShares) {
      const share = await this.shares.acceptedByName(
        kind,
        organizationId,
        name,
      );
      const shared = share
        ? await this.items.findOneBy({ id: share.itemId, status: 'active' })
        : null;
      if (shared) return shared;
    }
    return this.findActiveByName(kind, SHARED_CATALOG, name);
  }

  /** Items by ID, whatever their organization (a share's item). */
  findByIds(ids: readonly string[]): Promise<CatalogItemEntity[]> {
    return ids.length === 0
      ? Promise.resolve([])
      : this.items.findBy({ id: In([...ids]) });
  }

  /** An active template or kit by name, or null (resolving dependencies). */
  async findActiveByName(
    kind: CatalogKind,
    organizationId: string,
    name: string,
  ): Promise<CatalogItemEntity | null> {
    return this.items.findOneBy({
      organizationId,
      kind,
      name,
      status: 'active',
    });
  }

  /**
   * For changes to an item and its versions: the organization accepts
   * writes, and it's active (`CATALOG_ARCHIVED`). Locks its row until the
   * caller's transaction ends, so changes to one item take turns.
   */
  @Transactional()
  async lockForChange(
    kind: CatalogKind,
    organizationId: string,
    id: string,
  ): Promise<CatalogItemEntity> {
    const entity = await this.load(kind, organizationId, id, true);
    await this.assertAcceptsWrites(organizationId);
    if (entity.status !== 'active') {
      throw new CatalogArchivedError(CATALOG_KINDS[kind].label, id);
    }
    return entity;
  }

  /** Saves one change to a locked item, bumping its version: the change's event's `aggregateVersion`. */
  @Transactional()
  async recordChange(entity: CatalogItemEntity): Promise<number> {
    entity.version += 1;
    entity.updatedAt = new Date();
    await this.items.save(entity);
    return entity.version;
  }

  /**
   * Publishes one of an item's events (`created`, `updated`, `archived`,
   * or a version's with `version-` in front), at its current version.
   */
  async emit(
    entity: CatalogItemEntity,
    what: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    // The shared catalog is the platform's configuration, not an
    // organization's change: no events (Mnemon records organizations').
    if (isShared(entity.organizationId)) return;
    const prefix = CATALOG_KINDS[entity.kind].events;
    const eventType = (
      what.startsWith('version-')
        ? `${prefix}-version.${what.slice('version-'.length)}`
        : `${prefix}.${what}`
    ) as ArcheionEventType;
    // The payload's keys follow the kind (templateId or starterKitId), which
    // the event type's union can't tell from a string; the spec is checked in tests.
    await this.events.emit({
      eventType,
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: null,
      payload: payload as never,
    });
  }

  /** Polis's organization accepts writes; the shared catalog always does. */
  private async assertAcceptsWrites(organizationId: string): Promise<void> {
    if (isShared(organizationId)) return;
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
  }

  /** Scoped to the organization and kind: anything else is a 404. */
  private async load(
    kind: CatalogKind,
    organizationId: string,
    id: string,
    forUpdate = false,
  ): Promise<CatalogItemEntity> {
    const entity = await this.items.findOne({
      where: { id, organizationId, kind },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!entity) {
      throw new NotFoundException(
        `${CATALOG_KINDS[kind].label} ${id} not found`,
      );
    }
    return entity;
  }
}

/** The ID's name in a kind's events: `templateId`, `starterKitId`. */
export function idField(kind: CatalogKind): 'templateId' | 'starterKitId' {
  return kind === 'template' ? 'templateId' : 'starterKitId';
}

/** A version's ID's name in a kind's events: `templateVersionId`, `starterKitVersionId`. */
export function versionIdField(
  kind: CatalogKind,
): 'templateVersionId' | 'starterKitVersionId' {
  return kind === 'template' ? 'templateVersionId' : 'starterKitVersionId';
}
