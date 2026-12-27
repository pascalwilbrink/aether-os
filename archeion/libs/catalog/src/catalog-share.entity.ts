import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { ApiTypes } from '@archeion/core';

import type { CatalogKind } from './catalog-kind.js';

/**
 * One organization's template or starter kit offered to another
 * (`../../docs/archeion.md`, Sharing between organizations): one per item
 * and organization, reopened when it's offered again after a revocation.
 */
@Entity({ name: 'catalog_shares' })
@Check('ck_catalog_shares_kind', `kind IN ('template', 'starter_kit')`)
@Check(
  'ck_catalog_shares_status',
  `status IN ('offered', 'accepted', 'declined', 'revoked')`,
)
@Unique('uq_catalog_shares_item_id_organization_id', [
  'itemId',
  'organizationId',
])
// A name resolves to one accepted share at most.
@Index('uq_catalog_shares_accepted_name', ['organizationId', 'kind', 'name'], {
  unique: true,
  where: `status = 'accepted'`,
})
// What was offered to an organization, and an item's shares, newest first.
@Index('ix_catalog_shares_organization_id_created_at_id', [
  'organizationId',
  'createdAt',
  'id',
])
@Index('ix_catalog_shares_item_id_created_at_id', ['itemId', 'createdAt', 'id'])
export class CatalogShareEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  itemId: string;

  @Column({ type: 'text' })
  kind: CatalogKind;

  /** The item's name, which never changes. */
  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'uuid' })
  ownerOrganizationId: string;

  /** As Polis had it when it was offered. */
  @Column({ type: 'text' })
  ownerOrganizationName: string;

  /** The organization it's offered to. */
  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  organizationName: string;

  @Column({ type: 'text' })
  status: ApiTypes.CatalogShareStatus;

  @Column({ type: 'text' })
  offeredBy: string;

  @Column({ type: 'timestamptz' })
  offeredAt: Date;

  @Column({ type: 'text', nullable: true })
  decidedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  /** Grows by one with each change: its events' `aggregateVersion` and its `ETag`. */
  @Column({ type: 'integer' })
  version: number;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
