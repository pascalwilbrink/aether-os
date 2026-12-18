import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

export type InvitationRole = 'admin' | 'member' | 'viewer';
export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';
export type InvitationRevokeReason =
  'revoked' | 'inviter_lost_access' | 'person_deleted';

/**
 * An invitation of a person into their organization with a role
 * (`../docs/invitations.md`): a membership granted in advance by someone
 * who may grant it, applied when the person is linked to a user whose
 * address is verified. Kept after it stops being pending, as the record of
 * why access was granted.
 */
@Entity({ name: 'person_invitations' })
@Check('ck_person_invitations_role', `role IN ('admin', 'member', 'viewer')`)
@Check(
  'ck_person_invitations_status',
  `status IN ('pending', 'accepted', 'revoked', 'expired')`,
)
@Check(
  'ck_person_invitations_revoke_reason',
  `revoke_reason IS NULL OR revoke_reason IN ('revoked', 'inviter_lost_access', 'person_deleted')`,
)
// One pending invitation per person.
@Index('uq_person_invitations_person_id_pending', ['personId'], {
  unique: true,
  where: `status = 'pending'`,
})
// Keyset pagination within an organization: newest first, tie-broken by ID.
@Index('ix_person_invitations_organization_id_created_at_id', [
  'organizationId',
  'createdAt',
  'id',
])
// A person's latest invitation.
@Index('ix_person_invitations_person_id_created_at_id', [
  'personId',
  'createdAt',
  'id',
])
// Pending invitations past their time (the expiry poller).
@Index('ix_person_invitations_expires_at_pending', ['expiresAt'], {
  where: `status = 'pending'`,
})
export class PersonInvitationEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  /** No foreign key: the record outlives a deleted person. */
  @Column({ type: 'uuid' })
  personId: string;

  @Column({ type: 'text' })
  role: InvitationRole;

  @Column({ type: 'text' })
  status: InvitationStatus;

  /** The inviter's `sub`, checked again when the invitation is applied. */
  @Column({ type: 'text' })
  invitedBy: string;

  /** The inviter's `sub_type`: whose memberships to check. */
  @Column({ type: 'text' })
  invitedByType: string;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  /** When it stopped being pending. */
  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  revokedBy: string | null;

  @Column({ type: 'text', nullable: true })
  revokeReason: InvitationRevokeReason | null;

  /** The membership it granted, if any. */
  @Column({ type: 'uuid', nullable: true })
  membershipId: string | null;

  /** Incremented on every change; the `aggregateVersion` of its events. */
  @Column({ type: 'integer', default: 1 })
  version: number;
}
