import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

import type { OrganizationSettings } from './organization-settings.js';
import type { OrganizationStatus } from './organization-transitions.js';

@Entity({ name: 'organizations' })
@Unique('uq_organizations_slug', ['slug'])
@Check(
  'ck_organizations_status',
  `status IN ('active', 'suspended', 'deleting', 'deleted')`,
)
// Keyset pagination: newest first, tie-broken by ID.
@Index('ix_organizations_created_at_id', ['createdAt', 'id'])
// The deletion poller: organizations whose grace period ends first.
@Index('ix_organizations_deleting', ['deleteAfter'], {
  where: `status = 'deleting'`,
})
export class OrganizationEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  slug: string;

  @Column({ type: 'text' })
  status: OrganizationStatus;

  /**
   * Settings an owner may change (`organization-settings.ts`); only what
   * differs from the defaults is stored.
   */
  @Column({ type: 'jsonb', default: {} })
  settings: OrganizationSettings;

  @Column({ type: 'text' })
  createdBy: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  /**
   * Its deletion (docs/deletion.md): who asked and when, when it's deleted
   * for good (`deleting` until then), when it was, and when every service
   * had purged its data.
   */
  @Column({ type: 'timestamptz', nullable: true })
  deletionRequestedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  deletionRequestedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  deleteAfter: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  purgedAt: Date | null;

  /** Incremented on every change; the `aggregateVersion` of its events. */
  @Column({ type: 'integer', default: 1 })
  version: number;
}
