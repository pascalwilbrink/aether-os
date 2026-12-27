"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";

import { createAutomation } from "@/lib/api/kairos";
import { messageOf } from "@/lib/api/messages";
import {
  archiveProject,
  createProject,
  createProjectMembership,
  deleteProject,
  deleteProjectMembership,
  setProjectDepartment,
  updateProjectMembership,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { textOf, valuesOf, type FormState } from "@/lib/forms";
import { isProjectRole } from "@/lib/members";
import { NEW_PROJECT_AUTOMATION, newProjectFrom } from "@/lib/new-project";
import { orgPath } from "@/lib/pages";

// Each Server Function checks the person itself: it's its own endpoint.
// Polis caps the role by the organization role (PROJECT_ROLE_EXCEEDS_CAP).

const projectPath = (organizationId: string, projectId: string) =>
  orgPath(organizationId, `/projects/${projectId}`);

/**
 * Creates a project (Polis, `project:create`), in the department chosen,
 * and, when asked, the automation that starts agents on the work they're
 * made responsible for (Kairos). Then opens the project's page; one whose
 * automation Kairos refused says so there (`?automation=missing`).
 */
export async function createProjectAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = orgPath(organizationId, "/projects");
  const { accessToken } = await requireAdmin(organizationId, path);
  const checked = newProjectFrom({
    name: textOf(form, "name"),
    slug: textOf(form, "slug"),
    description: textOf(form, "description"),
    departmentId: textOf(form, "departmentId"),
  });
  if ("error" in checked) return { error: checked.error, values: valuesOf(form) };
  let projectId: string;
  try {
    projectId = (await createProject(accessToken, organizationId, checked.project)).id;
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  let automated = true;
  if (form.get("automate") === "on") {
    try {
      await createAutomation(accessToken, organizationId, projectId, NEW_PROJECT_AUTOMATION);
    } catch (error) {
      unstable_rethrow(error);
      // The project is there: its page says the automation isn't.
      automated = false;
    }
  }
  const created = projectPath(organizationId, projectId);
  redirect(automated ? created : `${created}?automation=missing`);
}

/** Moves a project into the department chosen, or out of any ("" in the form). */
export async function setProjectDepartmentAction(
  organizationId: string,
  projectId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = projectPath(organizationId, projectId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await setProjectDepartment(
      accessToken,
      organizationId,
      projectId,
      textOf(form, "departmentId") || null,
      version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/projects"));
  return { saved: true };
}

/** Archives a project: it takes no new work, and its roles stop changing. */
export async function archiveProjectAction(
  organizationId: string,
  projectId: string,
  version: number,
): Promise<FormState> {
  const path = projectPath(organizationId, projectId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await archiveProject(accessToken, organizationId, projectId, version);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/projects"));
  return {};
}

/**
 * Deletes an archived project for good, once its slug is typed again
 * (Polis, `project:manage`, people only; every service then purges what it
 * keeps for it), and goes back to the projects.
 */
export async function deleteProjectAction(
  organizationId: string,
  projectId: string,
  slug: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = projectPath(organizationId, projectId);
  const { accessToken } = await requireAdmin(organizationId, path);
  if (textOf(form, "confirmSlug") !== slug) {
    return { error: `Type ${slug} to delete the project.` };
  }
  try {
    await deleteProject(accessToken, organizationId, projectId, version);
  } catch (error) {
    unstable_rethrow(error);
    return { error: messageOf(error) };
  }
  revalidatePath(orgPath(organizationId, "/projects"));
  redirect(orgPath(organizationId, "/projects"));
}

export async function grantProjectRoleAction(
  organizationId: string,
  projectId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = projectPath(organizationId, projectId);
  const { accessToken } = await requireAdmin(organizationId, path);
  // `<subject type>:<ID>`: a person's user or a service account.
  const [subjectType, subject] = textOf(form, "subject").split(":");
  const role = textOf(form, "role");
  if ((subjectType !== "user" && subjectType !== "service_account") || !subject) {
    return { error: "Choose someone." };
  }
  if (!isProjectRole(role)) return { error: "Choose a role." };
  try {
    await createProjectMembership(accessToken, organizationId, projectId, {
      subjectType,
      subject,
      role,
    });
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}

export async function changeProjectRoleAction(
  organizationId: string,
  projectId: string,
  membershipId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = projectPath(organizationId, projectId);
  const { accessToken } = await requireAdmin(organizationId, path);
  const role = textOf(form, "role");
  if (!isProjectRole(role)) return { error: "Choose a role." };
  try {
    await updateProjectMembership(
      accessToken,
      organizationId,
      projectId,
      membershipId,
      role,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}

export async function removeProjectRoleAction(
  organizationId: string,
  projectId: string,
  membershipId: string,
): Promise<FormState> {
  const path = projectPath(organizationId, projectId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await deleteProjectMembership(
      accessToken,
      organizationId,
      projectId,
      membershipId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}

