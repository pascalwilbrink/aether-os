import { loadAccess } from "@/lib/access";
import { listOrganizationUsers } from "@/lib/api/pistis";
import { getPersonInvitation, type Person } from "@/lib/api/polis";
import type { Session } from "@aether-os/sign-in";
import { invitationOffer, outcomeOf } from "@/lib/invitations";
import { assignableRoles, roleLabel } from "@/lib/members";
import { orNotFound } from "@/lib/pages";

import { ActionButton } from "../../../../components/action-button";
import { GrantForm } from "../../../../components/role-forms";
import { Card } from "../../../../components/ui";
import {
  invitePersonAction,
  revokeInvitationAction,
} from "../../invitations/actions";
import { grantAccessAction } from "../../members/actions";
import { MemberControls } from "../../members/member-controls";
import { InviteForm } from "./invite-form";

/**
 * Whether someone may use the organization: their role (changed or taken
 * away here), access to give once they've signed up, or their invitation:
 * to send, to revoke while pending, or to send again (`docs/invitations.md`).
 */
export async function PersonAccess({
  session,
  organizationId,
  person,
}: {
  session: Session;
  organizationId: string;
  person: Person;
}) {
  const offer = invitationOffer(person);
  const invitation =
    offer.kind === "pending" ? (
      <PendingInvitation
        session={session}
        organizationId={organizationId}
        person={person}
      />
    ) : null;

  if (!person.userId) {
    return (
      <Card>
        {offer.kind === "pending" ? (
          invitation
        ) : (
          <NotInvited
            organizationId={organizationId}
            person={person}
            offer={offer.kind}
          />
        )}
      </Card>
    );
  }
  const { members, me } = await loadAccess(session, organizationId);
  const member = members.find((m) => m.userId === person.userId);
  return (
    <Card>
      {member ? (
        <MemberControls
          organizationId={organizationId}
          member={member}
          me={me}
        />
      ) : (
        <div className="space-y-4">
          {invitation}
          <div className="space-y-2">
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              They&apos;ve signed up, but can&apos;t use the organization yet.
            </p>
            <GrantForm
              action={grantAccessAction.bind(null, organizationId)}
              subject={person.userId}
              roles={assignableRoles(me.roles)}
              defaultRole="member"
              submitLabel="Give access"
            />
          </div>
        </div>
      )}
    </Card>
  );
}

/** Their pending invitation (by whom, until when), to revoke. */
async function PendingInvitation({
  session,
  organizationId,
  person,
}: {
  session: Session;
  organizationId: string;
  person: Person;
}) {
  const [invitation, users] = await Promise.all([
    orNotFound(
      getPersonInvitation(session.accessToken, organizationId, person.id),
    ),
    listOrganizationUsers(session.accessToken, organizationId),
  ]);
  const inviter =
    users.find((user) => user.id === invitation.invitedBy)?.displayName ??
    "someone no longer here";
  return (
    <div className="space-y-2">
      <p className="text-sm">
        Invited as{" "}
        <span className="font-medium">{roleLabel(invitation.role)}</span> by{" "}
        {inviter}.{" "}
        <span className="text-zinc-500">
          {outcomeOf(invitation, new Date())}.
        </span>
      </p>
      <p className="text-xs text-zinc-500">
        {person.userId
          ? "They've signed up: the role is theirs once their email address is verified."
          : `The role is theirs once they sign up with ${person.email} and it's verified.`}
      </p>
      <ActionButton
        action={revokeInvitationAction.bind(
          null,
          organizationId,
          person.id,
          invitation.version,
        )}
        label="Revoke invitation"
        pendingLabel="Revoking…"
        confirm={`Revoke ${person.name}'s invitation? They won't get the role when they sign up.`}
        danger
      />
    </div>
  );
}

/** Someone who hasn't signed up: invite them, or again after their last one expired or was revoked. */
function NotInvited({
  organizationId,
  person,
  offer,
}: {
  organizationId: string;
  person: Person;
  offer: "invite" | "invite_again" | "none";
}) {
  if (offer === "none") {
    return (
      <p className="text-sm text-zinc-500">
        They can be given access once they sign up with {person.email}.
      </p>
    );
  }
  const last = person.invitation?.status;
  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {offer === "invite_again"
          ? `Their last invitation ${last === "expired" ? "expired" : "was revoked"}. Invite them again:`
          : "They haven't signed up yet. Invite them:"}{" "}
        they get an email at {person.email}, and the role once they sign up with
        it and it&apos;s verified.
      </p>
      <InviteForm
        action={invitePersonAction.bind(null, organizationId, person.id)}
        submitLabel={offer === "invite_again" ? "Invite again" : "Invite"}
      />
    </div>
  );
}
