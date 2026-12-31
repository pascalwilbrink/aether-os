import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * An export's file to delete from Loculus (docs/export.md): the parts and
 * manifest of an export that failed or expired, and duplicate or late parts,
 * queued in the transaction that let them go and deleted by the worker.
 */
@Entity({ name: 'organization_export_file_deletions' })
export class OrganizationExportFileDeletionEntity {
  @PrimaryColumn({ type: 'uuid' })
  fileId: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'timestamptz' })
  queuedAt: Date;

  @Column({ type: 'integer', default: 0 })
  attempts: number;

  @Column({ type: 'timestamptz' })
  nextAttemptAt: Date;
}
