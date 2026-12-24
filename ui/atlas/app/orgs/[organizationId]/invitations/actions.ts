"use server";

import { revalidatePath } from "next/cache";

import { messageOf } from "@/lib/api/messages";
import {
  invitePerson,
  revokePersonInvitation,
  setRequireVerifiedEmail,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { textOf, valuesOf, type FormState } from "@/lib/forms";
import { invitationFrom } from "@/lib/invitations";
import { orgPath } from "@/lib/pages";

// Each Server Function checks the person itself: it's its own endpoint.

/** Invites someone (again) with a role, for `invitationDays` days. */
export async function invitePersonAction(
  organizationId: string,
  personId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = orgPath(organizationId, `/people/${personId}`);
  const { accessToken } = await requireAdmin(organizationId, path);
  const invitation = invitationFrom(
    textOf(form, "invitationRole"),
    textOf(form, "invitationDays"),
  );
  if ("error" in invitation) {
    return { error: invitation.error, values: valuesOf(form) };
  }
  try {
    await invitePerson(accessToken, organizationId, personId, invitation);
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/invitations"));
  return { saved: true };
}

/** Revokes someone's pending invitation, as it was read (`version`). */
export async function revokeInvitationAction(
  organizationId: string,
  personId: string,
  version: number,
): Promise<FormState> {
  const path = orgPath(organizationId, "/invitations");
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await revokePersonInvitation(
      accessToken,
      organizationId,
      personId,
      version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, `/people/${personId}`));
  return {};
}

/**
 * Turns the organization's `requireVerifiedEmail` on or off, as it was read
 * (`version`). Polis lets only owners; turning it off grants the pending
 * invitations of people who've signed up at once.
 */
export async function setRequireVerifiedEmailAction(
  organizationId: string,
  requireVerifiedEmail: boolean,
  version: number,
): Promise<FormState> {
  const path = orgPath(organizationId, "/settings");
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await setRequireVerifiedEmail(
      accessToken,
      organizationId,
      requireVerifiedEmail,
      version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/invitations"));
  return {};
}
