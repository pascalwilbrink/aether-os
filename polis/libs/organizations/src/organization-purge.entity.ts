import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A service's `tenant-purge.completed` for a deleted organization
 * (docs/deletion.md): Polis purges its own rows once every service has.
 */
@Entity({ name: 'organization_purges' })
export class OrganizationPurgeEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId: string;

  @PrimaryColumn({ type: 'text' })
  service: string;

  @Column({ type: 'timestamptz' })
  purgedAt: Date;

  @Column({ type: 'integer' })
  deletedRows: number;
}
