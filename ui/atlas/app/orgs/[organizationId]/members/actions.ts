"use server";

import { revalidatePath } from "next/cache";

import { messageOf } from "@/lib/api/messages";
import {
  createServiceAccount,
  setServiceAccountEnabled,
} from "@/lib/api/pistis";
import {
  createMembership,
  deleteMembership,
  updateMembership,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { textOf, valuesOf, type FormState } from "@/lib/forms";
import { isOrganizationRole, isServiceAccountRole } from "@/lib/members";
import { orgPath } from "@/lib/pages";

// Each Server Function checks the person itself: it's its own endpoint.
// Polis decides what's allowed (only owners manage owners, the last owner
// stays); these pass its refusals on.

const done = (organizationId: string): FormState => {
  // Members, people and projects all show access.
  revalidatePath(orgPath(organizationId), "layout");
  return {};
};

/** Gives a signed-up person (their user, `subject`) access with one role. */
export async function grantAccessAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/members"),
  );
  const subject = textOf(form, "subject");
  const role = textOf(form, "role");
  if (!subject) return { error: "Choose someone." };
  if (!isOrganizationRole(role)) return { error: "Choose a role." };
  try {
    await createMembership(accessToken, organizationId, {
      subjectType: "user",
      subject,
      roles: [role],
    });
  } catch (error) {
    return { error: messageOf(error) };
  }
  return done(organizationId);
}

export async function changeRoleAction(
  organizationId: string,
  membershipId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/members"),
  );
  const role = textOf(form, "role");
  if (!isOrganizationRole(role)) return { error: "Choose a role." };
  try {
    await updateMembership(accessToken, organizationId, membershipId, [role]);
  } catch (error) {
    return { error: messageOf(error) };
  }
  return done(organizationId);
}

export async function removeAccessAction(
  organizationId: string,
  membershipId: string,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/members"),
  );
  try {
    await deleteMembership(accessToken, organizationId, membershipId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  return done(organizationId);
}

// --- Service accounts: Pistis's, with their roles in Polis ---

/**
 * A new service account with an organization role: two calls, so a refused
 * role leaves the account without one, which the page shows with a way to
 * give it.
 */
export async function createServiceAccountAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/members"),
  );
  const values = valuesOf(form);
  const name = textOf(form, "name");
  const role = textOf(form, "role");
  if (!name) return { error: "Give it a name.", values };
  if (!isServiceAccountRole(role)) return { error: "Choose a role.", values };
  let accountId: string;
  try {
    accountId = (
      await createServiceAccount(accessToken, organizationId, {
        name,
        description: textOf(form, "description"),
      })
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  try {
    await createMembership(accessToken, organizationId, {
      subjectType: "service_account",
      subject: accountId,
      roles: [role],
    });
  } catch (error) {
    const message = messageOf(error);
    done(organizationId);
    return { error: `${name} was created, but without a role: ${message}` };
  }
  done(organizationId);
  return { saved: true };
}

/** Gives a service account without one an organization role. */
export async function grantServiceAccountAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/members"),
  );
  const role = textOf(form, "role");
  if (!isServiceAccountRole(role)) return { error: "Choose a role." };
  try {
    await createMembership(accessToken, organizationId, {
      subjectType: "service_account",
      subject: textOf(form, "subject"),
      roles: [role],
    });
  } catch (error) {
    return { error: messageOf(error) };
  }
  return done(organizationId);
}

/** Disables a service account (its tokens and API keys stop working), or enables it again. */
export async function setServiceAccountEnabledAction(
  organizationId: string,
  serviceAccountId: string,
  enabled: boolean,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/members"),
  );
  try {
    await setServiceAccountEnabled(
      accessToken,
      organizationId,
      serviceAccountId,
      enabled,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  return done(organizationId);
}
