import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * One rule's count for one key in its current window
 * (`PostgresRateLimitStore`), shared by every instance of the service.
 * Services that keep their counts in Postgres create the
 * `rate_limit_windows` table with a migration of their own
 * (`RateLimitWindowEntity` in their data source).
 */
@Entity({ name: 'rate_limit_windows' })
export class RateLimitWindowEntity {
  /** `<rule>:<scope>:<id>`. */
  @PrimaryColumn({ type: 'text' })
  key: string;

  /** The window's start (windows are aligned to their length). */
  @Column({ type: 'timestamptz' })
  windowStart: Date;

  @Column({ type: 'integer' })
  count: number;

  /** When the window ends: the pruner deletes it after. */
  @Index('IDX_rate_limit_windows_expires_at')
  @Column({ type: 'timestamptz' })
  expiresAt: Date;
}
