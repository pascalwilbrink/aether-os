import {
  Check,
  Column,
  Entity,
  Index,
  PrimaryColumn,
  Unique,
  VersionColumn,
} from 'typeorm';

import type { ApiTypes } from '@archeion/core';
import type { Manifest, PackageFileSummary } from '@archeion/packages';

import type { CatalogKind } from './catalog-kind.js';

/** One version of a template or a starter kit, with its package's summary (the zip is in Loculus). */
@Entity({ name: 'catalog_versions' })
@Check('ck_catalog_versions_kind', `kind IN ('template', 'starter_kit')`)
@Check(
  'ck_catalog_versions_status',
  `status IN ('draft', 'published', 'deprecated')`,
)
@Unique('uq_catalog_versions_item_id_version', ['itemId', 'version'])
// At most one draft per template or kit.
@Index('uq_catalog_versions_item_id_draft', ['itemId'], {
  unique: true,
  where: `status = 'draft'`,
})
// Keyset pagination: an item's versions, newest first.
@Index('ix_catalog_versions_item_id_created_at_id', [
  'itemId',
  'createdAt',
  'id',
])
export class CatalogVersionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  itemId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  kind: CatalogKind;

  /** The manifest's semantic version. */
  @Column({ type: 'text' })
  version: string;

  @Column({ type: 'text' })
  status: ApiTypes.VersionStatus;

  @Column({ type: 'jsonb' })
  manifest: Manifest;

  @Column({ type: 'jsonb' })
  parametersSchema: Record<string, unknown>;

  @Column({ type: 'jsonb' })
  files: PackageFileSummary[];

  /** The package: a zip, one of the organization's own files in Loculus. */
  @Column({ type: 'uuid' })
  packageFileId: string;

  @Column({ type: 'text' })
  packageSha256: string;

  @Column({ type: 'integer' })
  packageSizeBytes: number;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'text', nullable: true })
  publishedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  deprecatedAt: Date | null;

  /** Grows with every change to this version: its `ETag`. */
  @VersionColumn()
  revision: number;
}
