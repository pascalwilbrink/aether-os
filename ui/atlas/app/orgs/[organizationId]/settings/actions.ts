"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { messageOf } from "@/lib/api/messages";
import {
  cancelOrganizationDeletion,
  deleteOrganization,
  downloadOrganizationExport,
  requestOrganizationExport,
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

/**
 * Asks for an export of the organization's data (`docs/export.md`; owners,
 * signed in within 5 minutes). `key` is the form's own, so sending it twice
 * asks once.
 */
export async function requestExportAction(
  organizationId: string,
  key: string,
): Promise<FormState> {
  const path = orgPath(organizationId, "/settings");
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await requestOrganizationExport(accessToken, organizationId, key);
  } catch (error) {
    unstable_rethrow(error);
    return reauthenticationOf(error, path) ?? { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}

/** What the download button shows: the export's files, signed for a short while. */
export interface DownloadState extends FormState {
  files?: { fileName: string; sizeBytes: number; url: string }[];
  expiresAt?: string;
}

/** Signs the manifest and parts of a ready export for downloading (a fresh sign-in). */
export async function downloadExportAction(
  organizationId: string,
  exportId: string,
): Promise<DownloadState> {
  const path = orgPath(organizationId, "/settings");
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    const download = await downloadOrganizationExport(
      accessToken,
      organizationId,
      exportId,
    );
    return {
      expiresAt: download.expiresAt,
      files: [download.manifest, ...download.parts].map((file) => ({
        fileName: file.fileName,
        sizeBytes: file.sizeBytes,
        url: file.url,
      })),
    };
  } catch (error) {
    unstable_rethrow(error);
    return reauthenticationOf(error, path) ?? { error: messageOf(error) };
  }
}
