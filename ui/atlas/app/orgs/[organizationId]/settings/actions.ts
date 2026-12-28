"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { messageOf } from "@/lib/api/messages";
import {
  cancelOrganizationDeletion,
  deleteOrganization,
  setRequireMfa,
  type RequireMfa,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { textOf, type FormState } from "@/lib/forms";
import { confirmsSlug } from "@/lib/organization-deletion";
import { reauthenticationOf } from "@/lib/reauthentication";
import { orgPath } from "@/lib/pages";

// Each Server Function checks the person itself: it's its own endpoint.
// Polis lets only owners delete or keep the organization (`org:delete`).

/**
 * Asks for the organization to be deleted: its slug typed again (and
 * checked again by Polis), then `deleting` until the grace period ends.
 */
export async function deleteOrganizationAction(
  organizationId: string,
  slug: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = orgPath(organizationId, "/settings");
  const { accessToken } = await requireAdmin(organizationId, path);
  const typed = textOf(form, "confirmSlug");
  if (!confirmsSlug(typed, slug)) {
    return { error: `Type ${slug} to delete the organization.` };
  }
  try {
    await deleteOrganization(
      accessToken,
      organizationId,
      typed.trim(),
      version,
    );
  } catch (error) {
    unstable_rethrow(error);
    return reauthenticationOf(error, path) ?? { error: messageOf(error) };
  }
  revalidatePath(orgPath(organizationId), "layout");
  return {};
}

/** Keeps the organization while it's being deleted: active again. */
export async function cancelOrganizationDeletionAction(
  organizationId: string,
  version: number,
): Promise<FormState> {
  const path = orgPath(organizationId, "/settings");
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await cancelOrganizationDeletion(accessToken, organizationId, version);
  } catch (error) {
    unstable_rethrow(error);
    return { error: messageOf(error) };
  }
  revalidatePath(orgPath(organizationId), "layout");
  return {};
}

/**
 * Sets whose sign-ins need a second factor (`requireMfa`), as the settings
 * were read (`version`). Polis lets only owners.
 */
export async function setRequireMfaAction(
  organizationId: string,
  requireMfa: RequireMfa,
  version: number,
): Promise<FormState> {
  const path = orgPath(organizationId, "/settings");
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await setRequireMfa(accessToken, organizationId, requireMfa, version);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}
