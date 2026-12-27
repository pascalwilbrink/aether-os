import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@archeion/core';

import type { CatalogItemEntity } from './catalog-item.entity.js';
import type { CatalogKind } from './catalog-kind.js';
import { CatalogShareEntity } from './catalog-share.entity.js';

export interface NewShare {
  item: CatalogItemEntity;
  owner: { id: string; name: string };
  recipient: { id: string; name: string };
  offeredBy: string;
  now: Date;
}

/** Shares ↔ their API shape, with the shared item as it is now. */
@Injectable()
export class CatalogShareMapper {
  toEntity({
    item,
    owner,
    recipient,
    offeredBy,
    now,
  }: NewShare): CatalogShareEntity {
    return Object.assign(new CatalogShareEntity(), {
      id: uuidv7(),
      itemId: item.id,
      kind: item.kind,
      name: item.name,
      ownerOrganizationId: owner.id,
      ownerOrganizationName: owner.name,
      organizationId: recipient.id,
      organizationName: recipient.name,
      status: 'offered' as const,
      offeredBy,
      offeredAt: now,
      decidedBy: null,
      decidedAt: null,
      revokedAt: null,
      version: 1,
      createdAt: now,
    });
  }

  toResponse(
    entity: CatalogShareEntity,
    item: CatalogItemEntity,
  ): ApiTypes.CatalogShareResponse {
    return {
      id: entity.id,
      kind: shareKind(entity.kind),
      itemId: entity.itemId,
      name: entity.name,
      item: {
        displayName: item.displayName,
        description: item.description,
        category: item.category,
        tags: item.tags,
        templateType: item.kind === 'template' ? item.type : null,
        status: item.status,
        latestVersion:
          item.latestVersionId && item.latestVersion
            ? { id: item.latestVersionId, version: item.latestVersion }
            : null,
      },
      ownerOrganizationId: entity.ownerOrganizationId,
      ownerOrganizationName: entity.ownerOrganizationName,
      organizationId: entity.organizationId,
      organizationName: entity.organizationName,
      status: entity.status,
      offeredBy: entity.offeredBy,
      offeredAt: entity.offeredAt.toISOString(),
      decidedBy: entity.decidedBy,
      decidedAt: entity.decidedAt?.toISOString() ?? null,
      revokedAt: entity.revokedAt?.toISOString() ?? null,
      version: entity.version,
    };
  }
}

/** The API's and the events' name of a kind: `template`, `starter-kit`. */
export const shareKind = (kind: CatalogKind): 'template' | 'starter-kit' =>
  kind === 'template' ? 'template' : 'starter-kit';
