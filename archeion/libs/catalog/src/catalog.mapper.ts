import { Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import type { ApiTypes } from '@archeion/core';

import { CatalogItemEntity } from './catalog-item.entity.js';
import type { CatalogKind } from './catalog-kind.js';
import type { CatalogVersionEntity } from './catalog-version.entity.js';
import { isShared } from './shared-catalog.js';

export type ItemResponse =
  ApiTypes.TemplateResponse | ApiTypes.StarterKitResponse;
export type VersionResponse =
  ApiTypes.TemplateVersionResponse | ApiTypes.StarterKitVersionResponse;

export interface NewItem {
  name: string;
  type?: ApiTypes.TemplateType;
  displayName?: string;
  description?: string;
  category?: string | null;
  tags?: string[];
}

/** Catalog items and versions ↔ their API shapes (a template's or a starter kit's). */
@Injectable()
export class CatalogMapper {
  toItemEntity(
    kind: CatalogKind,
    dto: NewItem,
    organizationId: string,
    createdBy: string,
    now: Date,
  ): CatalogItemEntity {
    return Object.assign(new CatalogItemEntity(), {
      id: uuidv7(),
      organizationId,
      kind,
      name: dto.name,
      type: kind === 'template' ? (dto.type ?? null) : null,
      displayName: dto.displayName ?? dto.name,
      description: dto.description ?? '',
      category: dto.category ?? null,
      tags: dto.tags ?? [],
      status: 'active' as const,
      latestVersionId: null,
      latestVersion: null,
      draftVersionId: null,
      version: 1,
      createdBy,
      createdAt: now,
      updatedAt: now,
    });
  }

  toItemResponse(entity: CatalogItemEntity): ItemResponse {
    const common = {
      id: entity.id,
      organizationId: shownOrganization(entity.organizationId),
      name: entity.name,
      displayName: entity.displayName,
      description: entity.description,
      category: entity.category,
      tags: entity.tags,
      status: entity.status,
      latestVersion:
        entity.latestVersionId && entity.latestVersion
          ? { id: entity.latestVersionId, version: entity.latestVersion }
          : null,
      draftVersionId: entity.draftVersionId,
      version: entity.version,
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
    return entity.kind === 'template'
      ? { ...common, type: entity.type as ApiTypes.TemplateType }
      : common;
  }

  toVersionResponse(entity: CatalogVersionEntity): VersionResponse {
    const common = {
      id: entity.id,
      organizationId: shownOrganization(entity.organizationId),
      version: entity.version,
      status: entity.status,
      parametersSchema: entity.parametersSchema,
      files: entity.files,
      package: {
        sizeBytes: entity.packageSizeBytes,
        sha256: entity.packageSha256,
        fileCount: entity.files.length,
      },
      createdBy: entity.createdBy,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
      publishedBy: entity.publishedBy,
      publishedAt: entity.publishedAt?.toISOString() ?? null,
      deprecatedAt: entity.deprecatedAt?.toISOString() ?? null,
      revision: entity.revision,
    };
    return entity.kind === 'template'
      ? {
          ...common,
          templateId: entity.itemId,
          manifest: entity.manifest as ApiTypes.TemplateManifest,
        }
      : {
          ...common,
          starterKitId: entity.itemId,
          manifest: entity.manifest as ApiTypes.StarterKitManifest,
        };
  }
}

/** The API shows the shared catalog's as a null `organizationId`. */
const shownOrganization = (organizationId: string): string | null =>
  isShared(organizationId) ? null : organizationId;
