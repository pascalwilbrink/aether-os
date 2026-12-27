"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  createPlan,
  listStarterKitVersions,
  type PlanRequest,
} from "@/lib/api/archeion";
import { ApiError } from "@/lib/api/http";
import { applyPlan, resumePlanApplication } from "@/lib/api/initium";
import { messageOf } from "@/lib/api/messages";
import { requireAdmin } from "@/lib/auth/current";
import { optionalTextOf, textOf, valuesOf, type FormState } from "@/lib/forms";
import { NEW_REPOSITORY, parameterFields, parametersFrom } from "@/lib/kits";
import { newProjectFrom } from "@/lib/new-project";
import { orgPath } from "@/lib/pages";

// Each Server Function checks the person itself: it's its own endpoint.
// Archeion checks org:template:read; Initium applies with the person's token,
// so Polis, Agora, Hephaestus and Proxenos each check their own permissions.

const planPath = (organizationId: string, planId: string) =>
  orgPath(organizationId, `/catalog/plans/${planId}`);

/** An API error's message, with the fields it names. */
function withProblems(error: unknown): string {
  const message = messageOf(error);
  if (!(error instanceof ApiError) || error.problems.length === 0)
    return message;
  const listed = error.problems
    .slice(0, 8)
    .map((problem) => `${problem.path}: ${problem.message}`)
    .join("; ");
  return `${message} ${listed}`;
}

/**
 * A provisioning plan from a kit's version (Archeion, nothing made yet):
 * its parameters from the kit's schema, and a new project or an existing
 * one. Then on to the plan, to look at and apply. The idempotency key is
 * the form's, so sending it twice gives one plan.
 */
export async function createPlanAction(
  organizationId: string,
  starterKitId: string,
  versionId: string,
  idempotencyKey: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, `/catalog/kits/${starterKitId}`),
  );
  const fail = (error: string): FormState => ({
    error,
    values: valuesOf(form),
  });
  let schema: unknown;
  try {
    const versions = await listStarterKitVersions(
      accessToken,
      organizationId,
      starterKitId,
    );
    schema = versions.find(
      (version) => version.id === versionId,
    )?.parametersSchema;
  } catch (error) {
    return fail(messageOf(error));
  }
  if (!schema) return fail("That version is gone. Reload the page.");
  const parameters = parametersFrom(parameterFields(schema), (name) =>
    textOf(form, name),
  );
  if ("error" in parameters) return fail(parameters.error);

  const body: PlanRequest = {
    source: { versionId },
    parameters: parameters.parameters,
  };
  if (form.get("target") === "existing") {
    const projectId = textOf(form, "projectId");
    if (!projectId) return fail("Choose the project.");
    body.projectId = projectId;
  } else {
    const checked = newProjectFrom({
      name: textOf(form, "name"),
      slug: textOf(form, "slug"),
      description: textOf(form, "description"),
      departmentId: textOf(form, "departmentId"),
    });
    if ("error" in checked) return fail(checked.error);
    body.project = checked.project;
  }
  const setupAgentId = optionalTextOf(form, "setupAgentId");
  if (setupAgentId) body.setupAgentId = setupAgentId;

  let planId: string;
  try {
    planId = (
      await createPlan(accessToken, organizationId, body, idempotencyKey)
    ).id;
  } catch (error) {
    return fail(withProblems(error));
  }
  redirect(planPath(organizationId, planId));
}

/** Applies the plan through Initium; the page then shows how far it got. */
export async function applyPlanAction(
  organizationId: string,
  planId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = planPath(organizationId, planId);
  const { accessToken } = await requireAdmin(organizationId, path);
  const serviceAccountId = optionalTextOf(form, "serviceAccountId");
  const choice = optionalTextOf(form, "repositoryId");
  const installationId = optionalTextOf(form, "newRepositoryInstallationId");
  const name = optionalTextOf(form, "newRepositoryName");
  if (choice === NEW_REPOSITORY && (!installationId || !name)) {
    return {
      error: "Choose the GitHub organization and a name for the repository.",
      values: valuesOf(form),
    };
  }
  try {
    await applyPlan(accessToken, organizationId, {
      planId,
      ...(serviceAccountId ? { serviceAccountId } : {}),
      ...(choice === NEW_REPOSITORY
        ? {
            newRepository: {
              installationId: installationId as string,
              name: name as string,
              private: form.get("newRepositoryPrivate") === "on",
            },
          }
        : choice
          ? { repositoryId: choice }
          : {}),
    });
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  revalidatePath(path);
  return {};
}

/** Goes on with a stopped application, from the step that stopped it. */
export async function resumeApplicationAction(
  organizationId: string,
  planId: string,
  applicationId: string,
): Promise<FormState> {
  const path = planPath(organizationId, planId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await resumePlanApplication(accessToken, organizationId, applicationId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}
