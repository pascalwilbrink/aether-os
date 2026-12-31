import { Check, Column, Entity, PrimaryColumn } from 'typeorm';

import { bigintNumber } from './organization-export.entity.js';

/** One of a part's other zips. */
export interface OrganizationExportPartFile {
  fileId: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
}

export type OrganizationExportPartStatus = 'pending' | 'completed' | 'failed';

/** One service's part of an export, as it reported (`tenant-export.*`). */
@Entity({ name: 'organization_export_parts' })
@Check(
  'ck_organization_export_parts_status',
  `"status" IN ('pending', 'completed', 'failed')`,
)
export class OrganizationExportPartEntity {
  @PrimaryColumn({ type: 'uuid' })
  exportId: string;

  @PrimaryColumn({ type: 'text' })
  service: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'text' })
  status: OrganizationExportPartStatus;

  @Column({ type: 'uuid', nullable: true })
  fileId: string | null;

  @Column({ type: 'text', nullable: true })
  fileName: string | null;

  @Column({ type: 'text', nullable: true })
  sha256: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: bigintNumber() })
  sizeBytes: number | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  tables: { table: string; rows: number }[];

  /** The part's other zips (file bytes, `tenant-export.completed`'s `files`). */
  @Column({ type: 'jsonb', default: () => `'[]'` })
  files: OrganizationExportPartFile[];

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reportedAt: Date | null;

  /** Polis's own part: when an instance started writing it. */
  @Column({ type: 'timestamptz', nullable: true })
  claimedAt: Date | null;
}
