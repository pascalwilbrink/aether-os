"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  chooseGitHub,
  completeOnboarding,
  createOrganization,
  createProject,
  createStructure,
  currentOnboarding,
  inviteColleagues,
  setModelKey,
  skipStep,
  startOnboarding,
  type InvitationsRequest,
  type ModelKeyRequest,
  type Onboarding,
  type OrganizationRequest,
  type ProjectRequest,
  type SkippableStep,
  type StructureRequest,
} from "@/lib/api/initium";
import { ApiError } from "@/lib/api/http";
import { messageOf } from "@/lib/api/messages";
import { connectGitHub } from "@/lib/api/proxenos";
import { requireSession } from "@/lib/auth/current";

// Each Server Function checks the session itself: it's its own endpoint.
// Initium validates every request, and Polis and Pylon check the person's
// permissions, since all of it happens with their own token.

const PATH = "/onboarding";

export interface StepState {
  error?: string;
}

/** Runs a step, then shows the next one; a refusal is shown where it happened. */
async function run(
  step: (token: string) => Promise<Onboarding>,
  next: (onboarding: Onboarding) => string = () => PATH,
): Promise<StepState> {
  const { accessToken } = await requireSession(PATH);
  let onboarding: Onboarding;
  try {
    onboarding = await step(accessToken);
  } catch (error) {
    const message = messageOf(error);
    // A step can be refused half way: show what it made already.
    revalidatePath(PATH);
    return { error: message };
  }
  redirect(next(onboarding));
}

/**
 * Starts the onboarding (only now, so just looking starts nothing) and
 * creates the organization; then a sign-in for a token scoped to it, which
 * every later step needs.
 */
export async function organizationAction(
  body: OrganizationRequest,
): Promise<StepState> {
  return run(
    async (token) => {
      const { id } =
        (await currentOnboarding(token)) ?? (await startOnboarding(token));
      return createOrganization(token, id, body);
    },
    ({ organizationId }) =>
      `/auth/sign-in?organization=${organizationId}&returnTo=${encodeURIComponent(PATH)}`,
  );
}

export async function structureAction(
  id: string,
  body: StructureRequest,
): Promise<StepState> {
  return run((token) => createStructure(token, id, body));
}

export async function projectAction(
  id: string,
  body: ProjectRequest,
): Promise<StepState> {
  return run((token) => createProject(token, id, body));
}

export async function modelKeyAction(
  id: string,
  body: ModelKeyRequest,
): Promise<StepState> {
  return run((token) => setModelKey(token, id, body));
}

export async function githubAction(
  id: string,
  installationId: string,
): Promise<StepState> {
  return run((token) => chooseGitHub(token, id, { installationId }));
}

/**
 * Starts connecting the GitHub App for the onboarding's organization
 * (Proxenos, `org:manage`), then sends the person to GitHub; GitHub and
 * Proxenos bring them back to this step with `?github=`.
 */
export async function connectGitHubAction(
  organizationId: string,
): Promise<StepState> {
  const { accessToken } = await requireSession(PATH);
  let installUrl: string;
  try {
    ({ installUrl } = await connectGitHub(
      accessToken,
      organizationId,
      `${PATH}?step=github`,
    ));
  } catch (error) {
    return {
      error:
        error instanceof ApiError && error.status >= 500
          ? "GitHub can't be reached from Aether-os right now, or no GitHub App is set up for it yet. Skip this step, and connect it later on the Integrations page."
          : messageOf(error),
    };
  }
  redirect(installUrl);
}

export async function invitationsAction(
  id: string,
  body: InvitationsRequest,
): Promise<StepState> {
  return run((token) => inviteColleagues(token, id, body));
}

export async function skipAction(
  id: string,
  step: SkippableStep,
): Promise<StepState> {
  return run((token) => skipStep(token, id, step));
}

/**
 * Completes it, then on to the catalog (`?welcome=1`): its project can
 * start from a starter kit, the shared catalog's for a new organization.
 */
export async function completeAction(id: string): Promise<StepState> {
  return run(
    (token) => completeOnboarding(token, id),
    ({ organizationId }) => `/orgs/${organizationId}/catalog?welcome=1`,
  );
}
