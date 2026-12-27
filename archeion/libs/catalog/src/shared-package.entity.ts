import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A shared catalog version's package (the zip), kept in Archeion's own
 * database: Loculus keeps files only for organizations, and the shared
 * catalog belongs to none. Packages are at most 10 MiB, and there are few.
 */
@Entity({ name: 'shared_packages' })
export class SharedPackageEntity {
  @PrimaryColumn({
    type: 'uuid',
    primaryKeyConstraintName: 'pk_shared_packages',
  })
  id: string;

  @Column({ type: 'text' })
  fileName: string;

  @Column({ type: 'text' })
  sha256: string;

  @Column({ type: 'integer' })
  sizeBytes: number;

  @Column({ type: 'bytea' })
  bytes: Buffer;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
