import { Check, Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * The root account (CLAUDE.md, Root account): at most one row, id 1. Not a
 * user: no `sub`, no identities, no tokens, no memberships. It signs in
 * only on Pistis's `/setup` pages.
 */
@Entity({ name: 'root_account' })
@Check('ck_root_account_single_row', '"id" = 1')
export class RootAccountEntity {
  @PrimaryColumn({ type: 'smallint' })
  id: number;

  @Column({ type: 'text' })
  login: string;

  /** `scrypt$<log2 N>$<r>$<p>$<salt>$<hash>`, like users' passwords. */
  @Column({ type: 'text' })
  passwordHash: string;

  /** `root_account_enabled`: whether it can sign in. */
  @Column({ type: 'boolean' })
  enabled: boolean;

  /** When the deployment last set its login or password. */
  @Column({ type: 'timestamptz' })
  configuredAt: Date;

  /** When it was last disabled, by a person on `/setup` or the deployment. */
  @Column({ type: 'timestamptz', nullable: true })
  disabledAt: Date | null;
}
