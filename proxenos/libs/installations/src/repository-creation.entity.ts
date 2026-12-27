import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';

/**
 * A repository someone asked Proxenos to create on GitHub, kept before
 * GitHub is called: a retry with the same `Idempotency-Key` returns the
 * repository it made, or takes over the one GitHub made when its answer
 * was lost.
 */
@Entity({ name: 'repository_creations' })
@Unique('uq_repository_creations_key', ['requestedBy', 'idempotencyKey'])
export class RepositoryCreationEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'uuid' })
  installationId: string;

  /** The caller's `sub`. */
  @Column({ type: 'text' })
  requestedBy: string;

  @Column({ type: 'text' })
  idempotencyKey: string;

  /** `owner/name` on GitHub. */
  @Column({ type: 'text' })
  fullName: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'boolean' })
  private: boolean;

  /** Proxenos's repository once it's recorded; null while pending. */
  @Column({ type: 'uuid', nullable: true })
  repositoryId: string | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;
}
