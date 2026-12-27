import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';

import {
  AccessControl,
  ArcheionEvents,
  findPage,
  isUniqueViolation,
  mapPage,
  Transactional,
  type ApiTypes,
  type Page,
  type PageRequest,
} from '@archeion/core';
import { TenancyService } from '@archeion/tenancy';

import type { CatalogItemEntity } from './catalog-item.entity.js';
import { CATALOG_KINDS, type CatalogKind } from './catalog-kind.js';
import { CatalogShareEntity } from './catalog-share.entity.js';
import { CatalogShareMapper, shareKind } from './catalog-share.mapper.js';
import type { VersionResponse } from './catalog.mapper.js';
import {
  CatalogArchivedError,
  CatalogShareNameTakenError,
} from './catalog.errors.js';
import { CatalogVersionsService } from './catalog-versions.service.js';
import { CatalogService } from './catalog.service.js';

type ShareResponse = ApiTypes.CatalogShareResponse;

/** What another organization sees: anything but a revoked share. */
const SEEN: ApiTypes.CatalogShareStatus[] = ['offered', 'accepted', 'declined'];

export interface IncomingFilters {
  status?: ApiTypes.CatalogShareStatus;
  kind?: 'template' | 'starter-kit';
}

/**
 * Templates and starter kits one organization offers another
 * (`../../docs/archeion.md`, Sharing between organizations). The owner
 * offers and revokes, the other organization accepts and declines; every
 * change bumps the share's `version` and publishes an event in its
 * transaction, as the organization whose decision it was.
 */
@Injectable()
export class CatalogSharesService {
  constructor(
    @InjectRepository(CatalogShareEntity)
    private readonly shares: Repository<CatalogShareEntity>,
    private readonly mapper: CatalogShareMapper,
    private readonly catalog: CatalogService,
    private readonly versions: CatalogVersionsService,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    private readonly events: ArcheionEvents,
  ) {}

  /**
   * Offers an active item to another organization; `created` is false when
   * it was offered (or accepted, or declined) already, which comes back as
   * it is. A revoked share is reopened.
   */
  @Transactional()
  async offer(
    kind: CatalogKind,
    ownerOrganizationId: string,
    itemId: string,
    organizationId: string,
  ): Promise<{ share: ShareResponse; created: boolean }> {
    const item = await this.catalog.assertExists(
      kind,
      ownerOrganizationId,
      itemId,
    );
    if (organizationId === ownerOrganizationId) {
      throw new BadRequestException(
        'organizationId: an organization has its own items already.',
      );
    }
    const existing = await this.shares.findOne({
      where: { itemId, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    if (existing && existing.status !== 'revoked') {
      return { share: this.mapper.toResponse(existing, item), created: false };
    }
    if (item.status !== 'active') {
      throw new CatalogArchivedError(CATALOG_KINDS[kind].label, itemId);
    }
    const owner =
      await this.tenancy.assertOrganizationAcceptsWrites(ownerOrganizationId);
    const recipient = await this.tenancy.organization(organizationId);
    const now = new Date();
    const offeredBy = this.access.principal().sub;
    let share: CatalogShareEntity;
    if (existing) {
      share = Object.assign(existing, {
        status: 'offered' as const,
        ownerOrganizationName: owner.name,
        organizationName: recipient.name,
        offeredBy,
        offeredAt: now,
        decidedBy: null,
        decidedAt: null,
        revokedAt: null,
        version: existing.version + 1,
      });
      await this.shares.save(share);
    } else {
      share = this.mapper.toEntity({
        item,
        owner: { id: owner.id, name: owner.name },
        recipient: { id: recipient.id, name: recipient.name },
        offeredBy,
        now,
      });
      try {
        await this.shares.insert(share);
      } catch (error) {
        // Offered at the same moment by someone else: theirs stands.
        if (!isUniqueViolation(error)) throw error;
        const theirs = await this.shares.findOneByOrFail({
          itemId,
          organizationId,
        });
        return { share: this.mapper.toResponse(theirs, item), created: false };
      }
    }
    await this.emit(share, 'offered', ownerOrganizationId);
    return { share: this.mapper.toResponse(share, item), created: true };
  }

  /** An item's shares, newest first, revoked ones included. */
  async listForItem(
    kind: CatalogKind,
    ownerOrganizationId: string,
    itemId: string,
    page: PageRequest,
  ): Promise<Page<ShareResponse>> {
    const item = await this.catalog.assertExists(
      kind,
      ownerOrganizationId,
      itemId,
    );
    const entities = await findPage(
      this.shares,
      { where: { itemId }, sortBy: 'createdAt', direction: 'DESC' },
      page,
    );
    return mapPage(entities, (entity) => this.mapper.toResponse(entity, item));
  }

  /** Ends a share, whatever its status; revoking a revoked one returns it. */
  @Transactional()
  async revoke(
    kind: CatalogKind,
    ownerOrganizationId: string,
    itemId: string,
    shareId: string,
  ): Promise<ShareResponse> {
    const item = await this.catalog.assertExists(
      kind,
      ownerOrganizationId,
      itemId,
    );
    const share = await this.shares.findOne({
      where: { id: shareId, itemId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!share) throw new NotFoundException(`Share ${shareId} not found`);
    if (share.status === 'revoked') return this.mapper.toResponse(share, item);
    await this.tenancy.assertOrganizationAcceptsWrites(ownerOrganizationId);
    share.status = 'revoked';
    share.revokedAt = new Date();
    share.version += 1;
    await this.shares.save(share);
    await this.emit(share, 'revoked', ownerOrganizationId);
    return this.mapper.toResponse(share, item);
  }

  /** What other organizations offered this one, newest first; revoked ones left out. */
  async listIncoming(
    organizationId: string,
    filters: IncomingFilters,
    page: PageRequest,
  ): Promise<Page<ShareResponse>> {
    const entities = await findPage(
      this.shares,
      {
        where: {
          organizationId,
          status: filters.status
            ? SEEN.includes(filters.status)
              ? filters.status
              : []
            : SEEN,
          ...(filters.kind
            ? {
                kind: filters.kind === 'template' ? 'template' : 'starter_kit',
              }
            : {}),
        },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    const items = await this.itemsOf(entities.items);
    return mapPage(entities, (entity) =>
      this.mapper.toResponse(entity, items.get(entity.itemId)!),
    );
  }

  async findIncoming(
    organizationId: string,
    shareId: string,
  ): Promise<ShareResponse> {
    const share = await this.loadIncoming(organizationId, shareId);
    return this.mapper.toResponse(share, await this.itemOf(share));
  }

  /** Accepting: its versions compose here, its name resolves (`CATALOG_SHARE_NAME_TAKEN`). */
  accept(organizationId: string, shareId: string): Promise<ShareResponse> {
    return this.decide(organizationId, shareId, 'accepted');
  }

  /** Declining an offer, or no longer using an accepted share. */
  decline(organizationId: string, shareId: string): Promise<ShareResponse> {
    return this.decide(organizationId, shareId, 'declined');
  }

  /** A share's published and deprecated versions, while it's offered or accepted. */
  async listVersions(
    organizationId: string,
    shareId: string,
    page: PageRequest,
  ): Promise<Page<VersionResponse>> {
    const share = await this.loadReadable(organizationId, shareId);
    return this.versions.listOffered(share.itemId, page);
  }

  async findVersion(
    organizationId: string,
    shareId: string,
    versionId: string,
  ): Promise<VersionResponse> {
    const share = await this.loadReadable(organizationId, shareId);
    return this.versions.findOfferedById(share.itemId, versionId);
  }

  @Transactional()
  private async decide(
    organizationId: string,
    shareId: string,
    status: 'accepted' | 'declined',
  ): Promise<ShareResponse> {
    const share = await this.loadIncoming(organizationId, shareId, true);
    const item = await this.itemOf(share);
    if (share.status === status) return this.mapper.toResponse(share, item);
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    share.status = status;
    share.decidedBy = this.access.principal().sub;
    share.decidedAt = new Date();
    share.version += 1;
    try {
      await this.shares.save(share);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new CatalogShareNameTakenError(
          CATALOG_KINDS[share.kind].label.toLowerCase(),
          share.name,
        );
      }
      throw error;
    }
    await this.emit(share, status, organizationId);
    return this.mapper.toResponse(share, item);
  }

  /** Offered to this organization and not revoked; anything else is a 404. */
  private async loadIncoming(
    organizationId: string,
    shareId: string,
    forUpdate = false,
  ): Promise<CatalogShareEntity> {
    const share = await this.shares.findOne({
      where: { id: shareId, organizationId, status: In(SEEN) },
      ...(forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!share) throw new NotFoundException(`Share ${shareId} not found`);
    return share;
  }

  /** Its versions are readable while it's offered or accepted. */
  private async loadReadable(
    organizationId: string,
    shareId: string,
  ): Promise<CatalogShareEntity> {
    const share = await this.loadIncoming(organizationId, shareId);
    if (share.status === 'declined') {
      throw new NotFoundException(`Share ${shareId} not found`);
    }
    return share;
  }

  private async itemOf(share: CatalogShareEntity): Promise<CatalogItemEntity> {
    const [item] = await this.catalog.findByIds([share.itemId]);
    return item;
  }

  private async itemsOf(
    shares: readonly CatalogShareEntity[],
  ): Promise<Map<string, CatalogItemEntity>> {
    const items = await this.catalog.findByIds([
      ...new Set(shares.map((share) => share.itemId)),
    ]);
    return new Map(items.map((item) => [item.id, item]));
  }

  /** An offer and a revocation are the owner's events; a decision the other organization's. */
  private async emit(
    share: CatalogShareEntity,
    what: 'offered' | 'accepted' | 'declined' | 'revoked',
    organizationId: string,
  ): Promise<void> {
    await this.events.emit({
      eventType: `catalog-share.${what}`,
      aggregateId: share.id,
      aggregateVersion: share.version,
      organizationId,
      projectId: null,
      payload: {
        shareId: share.id,
        kind: shareKind(share.kind),
        itemId: share.itemId,
        name: share.name,
        ownerOrganizationId: share.ownerOrganizationId,
        organizationId: share.organizationId,
        status: share.status,
      },
    });
  }
}
