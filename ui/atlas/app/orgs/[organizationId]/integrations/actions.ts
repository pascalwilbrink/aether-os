"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ApiError } from "@/lib/api/http";
import { messageOf } from "@/lib/api/messages";
import { connectGitHub, syncInstallation } from "@/lib/api/proxenos";
import { requireAdmin } from "@/lib/auth/current";
import type { FormState } from "@/lib/forms";
import { orgPath } from "@/lib/pages";

// Each Server Function checks the person itself: it's its own endpoint.

const integrationsPath = (organizationId: string) =>
  orgPath(organizationId, "/integrations");

/** Proxenos's refusals, and Proxenos (or GitHub behind it) not answering. */
const githubMessageOf = (error: unknown): string =>
  error instanceof ApiError && error.status >= 500
    ? "GitHub can't be reached from Aether-os right now, or no GitHub App is set up for it yet. Try again later."
    : messageOf(error);

/**
 * Starts connecting the GitHub App (`org:manage`), then sends the person to
 * GitHub's installation page. GitHub and Proxenos bring them back here with
 * `?github=connected` or `failed`.
 */
export async function connectGitHubAction(
  organizationId: string,
): Promise<FormState> {
  const path = integrationsPath(organizationId);
  const { accessToken } = await requireAdmin(organizationId, path);
  let installUrl: string;
  try {
    ({ installUrl } = await connectGitHub(accessToken, organizationId, path));
  } catch (error) {
    return { error: githubMessageOf(error) };
  }
  redirect(installUrl);
}

/** Reads an installation from GitHub again: repositories added or removed since. */
export async function syncInstallationAction(
  organizationId: string,
  installationId: string,
): Promise<FormState> {
  const path = integrationsPath(organizationId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await syncInstallation(accessToken, organizationId, installationId);
  } catch (error) {
    return { error: githubMessageOf(error) };
  }
  revalidatePath(path);
  return {};
}
