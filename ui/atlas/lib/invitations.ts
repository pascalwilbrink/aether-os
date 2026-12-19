/**
 * Invitations (`docs/invitations.md`): what Atlas says about them, which
 * ones a page lists, and what a person's Access panel offers. Pure, tested
 * (`invitations.test.ts`).
 */
import type {
  Invitation,
  InvitationRole,
  InvitationStatus,
  InvitationSummary,
} from "./api/polis";
import { ORGANIZATION_ROLES } from "./members";

/** The roles someone can be invited with: never owner. */
export const INVITATION_ROLES = ORGANIZATION_ROLES.filter(
  (
    entry,
  ): entry is (typeof ORGANIZATION_ROLES)[number] & { role: InvitationRole } =>
    entry.role !== "owner",
);

export const INVITATION_STATUSES: {
  status: InvitationStatus;
  label: string;
}[] = [
  { status: "pending", label: "Pending" },
  { status: "accepted", label: "Accepted" },
  { status: "revoked", label: "Revoked" },
  { status: "expired", label: "Expired" },
];

/** How long an invitation lasts: Polis takes 1 to 90 days, 30 when not given. */
export const EXPIRY_DAYS = { min: 1, max: 90, default: 30 } as const;

export const statusLabel = (status: InvitationStatus): string =>
  INVITATION_STATUSES.find((entry) => entry.status === status)?.label ?? status;

/** The status a `?status=` asks for: one of Polis's, else pending. */
export function statusFrom(
  value: string | string[] | undefined,
): InvitationStatus {
  return (
    INVITATION_STATUSES.find((entry) => entry.status === value)?.status ??
    "pending"
  );
}

export const isInvitationRole = (value: unknown): value is InvitationRole =>
  INVITATION_ROLES.some((entry) => entry.role === value);

/**
 * An invitation from a form's `invitationRole` and `invitationDays`, or an
 * error to show: a role Polis takes and whole days within its limits.
 */
export function invitationFrom(
  role: string,
  days: string,
): { role: InvitationRole; expiresInDays: number } | { error: string } {
  if (!isInvitationRole(role)) {
    return { error: "Choose the role they're invited with." };
  }
  const text = days.trim();
  const expiresInDays = text === "" ? EXPIRY_DAYS.default : Number(text);
  if (
    !Number.isInteger(expiresInDays) ||
    expiresInDays < EXPIRY_DAYS.min ||
    expiresInDays > EXPIRY_DAYS.max
  ) {
    return {
      error: `An invitation lasts ${EXPIRY_DAYS.min} to ${EXPIRY_DAYS.max} days.`,
    };
  }
  return { role, expiresInDays };
}

const DAY = 24 * 60 * 60 * 1000;

/** "today", "in 3 days", "yesterday", "12 days ago": whole days from `now`. */
export function relativeDays(at: string, now: Date): string {
  const days = Math.round((new Date(at).getTime() - now.getTime()) / DAY);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/** Whether a pending invitation's time is up (Polis expires it shortly after). */
export const isPastExpiry = (invitation: { expiresAt: string }, now: Date) =>
  new Date(invitation.expiresAt).getTime() <= now.getTime();

const REVOKE_REASONS: Record<
  NonNullable<Invitation["revokeReason"]>,
  string
> = {
  revoked: "revoked",
  inviter_lost_access: "revoked: the inviter is no longer an owner or admin",
  person_deleted: "revoked: the person was deleted",
};

/** What became of an invitation, and when: "Expires in 3 days", "Accepted 2 days ago", … */
export function outcomeOf(
  invitation: Pick<
    Invitation,
    "status" | "expiresAt" | "decidedAt" | "revokeReason"
  >,
  now: Date,
): string {
  const decided = invitation.decidedAt
    ? ` ${relativeDays(invitation.decidedAt, now)}`
    : "";
  switch (invitation.status) {
    case "pending":
      return isPastExpiry(invitation, now)
        ? "Expired, closing soon"
        : `Expires ${relativeDays(invitation.expiresAt, now)}`;
    case "accepted":
      return `Accepted${decided}`;
    case "expired":
      return `Expired${decided || ` ${relativeDays(invitation.expiresAt, now)}`}`;
    case "revoked": {
      const reason = REVOKE_REASONS[invitation.revokeReason ?? "revoked"];
      return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}${decided}`;
    }
  }
}

export interface InvitationRow {
  id: string;
  personId: string;
  /** The person's name and address, or null once they were deleted. */
  person: { name: string; email: string } | null;
  role: InvitationRole;
  status: InvitationStatus;
  invitedBy: string;
  createdAt: string;
  outcome: string;
  /** Pending invitations can be revoked, as read. */
  revocable: boolean;
  version: number;
}

/** Invitations with their person and inviter named (from Polis's persons and Pistis's users). */
export function invitationRows(
  invitations: Invitation[],
  persons: { id: string; name: string; email: string }[],
  users: { id: string; displayName: string }[],
  now: Date,
): InvitationRow[] {
  const personById = new Map(persons.map((person) => [person.id, person]));
  const userById = new Map(users.map((user) => [user.id, user]));
  return invitations.map((invitation) => {
    const person = personById.get(invitation.personId);
    return {
      id: invitation.id,
      personId: invitation.personId,
      person: person ? { name: person.name, email: person.email } : null,
      role: invitation.role,
      status: invitation.status,
      invitedBy:
        userById.get(invitation.invitedBy)?.displayName ??
        `Unknown user ${invitation.invitedBy.slice(0, 8)}`,
      createdAt: invitation.createdAt,
      outcome: outcomeOf(invitation, now),
      revocable: invitation.status === "pending",
      version: invitation.version,
    };
  });
}

/**
 * What a person's Access panel offers about invitations:
 * - `pending`: their invitation, to revoke (also for someone signed up whose
 *   address isn't verified yet);
 * - `invite`: someone who hasn't signed up and was never invited;
 * - `invite_again`: their last invitation expired or was revoked;
 * - `none`: they've signed up (they're given access directly), or their
 *   invitation was accepted.
 */
export type InvitationOffer =
  | { kind: "pending" }
  | { kind: "invite" }
  | { kind: "invite_again"; last: InvitationStatus }
  | { kind: "none" };

export function invitationOffer(person: {
  userId: string | null;
  invitation: InvitationSummary | null;
}): InvitationOffer {
  const invitation = person.invitation;
  if (invitation?.status === "pending") return { kind: "pending" };
  if (person.userId) return { kind: "none" };
  if (!invitation) return { kind: "invite" };
  if (invitation.status === "accepted") return { kind: "none" };
  return { kind: "invite_again", last: invitation.status };
}
