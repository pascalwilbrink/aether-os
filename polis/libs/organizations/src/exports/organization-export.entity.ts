import { Check, Column, Entity, Index, PrimaryColumn, Unique } from 'typeorm';

export type OrganizationExportStatus =
  'requested' | 'ready' | 'failed' | 'expired' | 'cancelled';

/** An organization's export (docs/export.md): the parts, then the manifest. */
@Entity({ name: 'organization_exports' })
@Check(
  'ck_organization_exports_status',
  `"status" IN ('requested', 'ready', 'failed', 'expired', 'cancelled')`,
)
@Unique('uq_organization_exports_organization_id_idempotency_key', [
  'organizationId',
  'idempotencyKey',
])
@Index('ix_organization_exports_organization_id_requested_at_id', [
  'organizationId',
  'requestedAt',
  'id',
])
@Index('ix_organization_exports_status', ['status'])
export class OrganizationExportEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  status: OrganizationExportStatus;

  @Column({ type: 'text' })
  requestedBy: string;

  @Column({ type: 'timestamptz' })
  requestedAt: Date;

  @Column({ type: 'text' })
  idempotencyKey: string;

  @Column({ type: 'timestamptz', nullable: true })
  readyAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  failedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  /** `part-failed`, `timed-out` or `organization-deleted`. */
  @Column({ type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ type: 'uuid', nullable: true })
  manifestFileId: string | null;

  @Column({ type: 'text', nullable: true })
  manifestSha256: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: bigintNumber() })
  manifestSizeBytes: number | null;

  @Column({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'integer', default: 1 })
  version: number;
}

export function bigintNumber() {
  return {
    to: (value: number | null) => value,
    from: (value: string | null) => (value === null ? null : Number(value)),
  };
}
