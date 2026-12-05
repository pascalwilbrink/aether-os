import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * When a principal's access in an organization last changed (Polis revoked
 * or changed one of its memberships), so tokens issued before then are
 * refused (`AccessChanges`). Services create the `access_changes` table
 * with a migration of their own (`AccessChangeEntity` in their data source).
 */
@Entity({ name: 'access_changes' })
export class AccessChangeEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId: string;

  /** The principal's Pistis `sub`. */
  @PrimaryColumn({ type: 'text' })
  sub: string;

  /** When Polis made the latest change (the event's `occurredAt`). */
  @Column({ type: 'timestamptz' })
  changedAt: Date;
}
