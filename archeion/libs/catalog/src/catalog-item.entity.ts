import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@archeion/core';

import type { CatalogKind } from './catalog-kind.js';

/** A template or a starter kit: its identity and what the catalog shows. */
@Entity({ name: 'catalog_items' })
@Check('ck_catalog_items_kind', `kind IN ('template', 'starter_kit')`)
@Check('ck_catalog_items_status', `status IN ('active', 'archived')`)
@Check(
  'ck_catalog_items_type',
  `(kind = 'template' AND type IN ('resource', 'files')) OR (kind = 'starter_kit' AND type IS NULL)`,
)
@Unique('uq_catalog_items_organization_id_kind_name', [
  'organizationId',
  'kind',
  'name',
])
// Keyset pagination: an organization's templates or kits, newest first.
@Index('ix_catalog_items_organization_id_kind_created_at_id', [
  'organizationId',
  'kind',
  'createdAt',
  'id',
])
export class CatalogItemEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  kind: CatalogKind;

  /** Never changes: every version's manifest carries it. */
  @Column({ type: 'text' })
  name: string;

  /** A template's: `resource` or `files`; null for a starter kit. */
  @Column({ type: 'text', nullable: true })
  type: ApiTypes.TemplateType | null;

  @Column({ type: 'text' })
  displayName: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text', nullable: true })
  category: string | null;

  @Column({ type: 'text', array: true })
  tags: string[];

  @Column({ type: 'text' })
  status: ApiTypes.CatalogStatus;

  /** The highest published version (deprecated ones aren't counted). */
  @Column({ type: 'uuid', nullable: true })
  latestVersionId: string | null;

  @Column({ type: 'text', nullable: true })
  latestVersion: string | null;

  /** Its draft, if it has one. */
  @Column({ type: 'uuid', nullable: true })
  draftVersionId: string | null;

  /** Grows by one with each change to it and its versions: its events' `aggregateVersion` and its `ETag`. */
  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;
}
