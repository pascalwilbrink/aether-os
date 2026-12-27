"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  archiveCatalogItem,
  catalogPackage,
  createCatalogItem,
  createCatalogVersion,
  createPlan,
  decideCatalogShare,
  findCatalogItem,
  listCatalogVersions,
  listShareVersions,
  listStarterKitVersions,
  replaceCatalogVersion,
  revokeCatalogShare,
  shareCatalogItem,
  transitionCatalogVersion,
  validatePackage,
  type CatalogKind,
  type PackageFiles,
  type PackageValidation,
  type PlanRequest,
} from "@/lib/api/archeion";
import { ApiError } from "@/lib/api/http";
import { applyPlan, resumePlanApplication } from "@/lib/api/initium";
import { messageOf } from "@/lib/api/messages";
import { requireAdmin } from "@/lib/auth/current";
import { optionalTextOf, textOf, valuesOf, type FormState } from "@/lib/forms";
import {
  NEW_REPOSITORY,
  parameterFields,
  parametersFrom,
  shareRecipient,
  templateTypeOf,
} from "@/lib/kits";
import { newProjectFrom } from "@/lib/new-project";
import { orgPath } from "@/lib/pages";

// Each Server Function checks the person itself: it's its own endpoint.
// Archeion checks org:template:read (plans), org:template:write (importing)
// and org:template:publish; Initium applies with the person's token,
// so Polis, Agora, Hephaestus and Proxenos each check their own permissions.

const planPath = (organizationId: string, planId: string) =>
  orgPath(organizationId, `/catalog/plans/${planId}`);

const sharePath = (organizationId: string, shareId: string) =>
  orgPath(organizationId, `/catalog/shares/${shareId}`);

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
  return planFromForm(
    accessToken,
    organizationId,
    versionId,
    idempotencyKey,
    async () =>
      (
        await listStarterKitVersions(accessToken, organizationId, starterKitId)
      ).find((version) => version.id === versionId)?.parametersSchema,
    form,
  );
}

/** The same from a kit another organization shared with this one. */
export async function createSharedPlanAction(
  organizationId: string,
  shareId: string,
  versionId: string,
  idempotencyKey: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    sharePath(organizationId, shareId),
  );
  return planFromForm(
    accessToken,
    organizationId,
    versionId,
    idempotencyKey,
    async () =>
      (await listShareVersions(accessToken, organizationId, shareId)).find(
        (version) => version.id === versionId,
      )?.parametersSchema,
    form,
  );
}

/** The plan a kit's form asks for, made in Archeion; then on to it. */
async function planFromForm(
  accessToken: string,
  organizationId: string,
  versionId: string,
  idempotencyKey: string,
  schemaOf: () => Promise<unknown>,
  form: FormData,
): Promise<FormState> {
  const fail = (error: string): FormState => ({
    error,
    values: valuesOf(form),
  });
  let schema: unknown;
  try {
    schema = await schemaOf();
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

/** Where an item of the organization's catalog is shown. */
const itemPath = (organizationId: string, kind: CatalogKind, itemId: string) =>
  orgPath(
    organizationId,
    kind === "starter-kits"
      ? `/catalog/kits/${itemId}`
      : `/catalog/templates/${itemId}`,
  );

export interface ImportResult {
  error?: string;
  /** Archeion's check of the package: what it is and what's wrong with it. */
  check?: PackageValidation;
}

/** A package checked by Archeion, nothing kept. */
export async function checkPackageAction(
  organizationId: string,
  files: PackageFiles,
): Promise<ImportResult> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/catalog/import"),
  );
  try {
    return { check: await validatePackage(accessToken, organizationId, files) };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

/**
 * A package imported as the pnpm seed in archeion/ does it: checked, its
 * template or starter kit found by name or created (a template's type from
 * its manifest), its version added as a draft (or the item's draft
 * replaced by it, when there is one), and published when asked. Then on to
 * the item's page.
 */
export async function importPackageAction(
  organizationId: string,
  files: PackageFiles,
  publish: boolean,
): Promise<ImportResult> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/catalog/import"),
  );
  let target: string;
  try {
    const check = await validatePackage(accessToken, organizationId, files);
    if (!check.valid || !check.kind || !check.name) {
      return { check, error: "Archeion refused the package." };
    }
    const kind: CatalogKind =
      check.kind === "StarterKit" ? "starter-kits" : "templates";
    const manifest =
      files.find((file) => file.path === "archeion.yaml")?.content ?? "";
    const item =
      (await findCatalogItem(accessToken, organizationId, kind, check.name)) ??
      (await createCatalogItem(
        accessToken,
        organizationId,
        kind,
        kind === "templates"
          ? { name: check.name, type: templateTypeOf(manifest) }
          : { name: check.name },
      ));
    if (item.status === "archived") {
      return {
        check,
        error: `${check.name} is archived: it takes no new versions. Import it under another name.`,
      };
    }
    let version;
    try {
      version = await createCatalogVersion(
        accessToken,
        organizationId,
        kind,
        item.id,
        files,
      );
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "CATALOG_DRAFT_EXISTS")
        throw error;
      // One draft at a time: this package replaces it.
      const draft = (
        await listCatalogVersions(accessToken, organizationId, kind, item.id)
      ).find((v) => v.status === "draft");
      if (!draft) throw error;
      version = await replaceCatalogVersion(
        accessToken,
        organizationId,
        kind,
        item.id,
        draft.id,
        draft.revision,
        files,
      );
    }
    if (publish) {
      await transitionCatalogVersion(
        accessToken,
        organizationId,
        kind,
        item.id,
        version.id,
        "publish",
        version.revision,
      );
    }
    target = `${itemPath(organizationId, kind, item.id)}?version=${version.id}`;
  } catch (error) {
    return { error: withProblems(error) };
  }
  revalidatePath(orgPath(organizationId, "/catalog"));
  redirect(target);
}

/** Publishes a draft or deprecates a published version of the organization's. */
export async function versionAction(
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  versionId: string,
  revision: number,
  action: "publish" | "deprecate",
): Promise<FormState> {
  const path = itemPath(organizationId, kind, itemId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await transitionCatalogVersion(
      accessToken,
      organizationId,
      kind,
      itemId,
      versionId,
      action,
      revision,
    );
  } catch (error) {
    return { error: withProblems(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/catalog"));
  return { saved: true };
}

/** Opens a signed download of a version's package (a zip). */
export async function downloadPackageAction(
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  versionId: string,
): Promise<FormState> {
  const path = itemPath(organizationId, kind, itemId);
  const { accessToken } = await requireAdmin(organizationId, path);
  let url: string;
  try {
    url = (
      await catalogPackage(accessToken, organizationId, kind, itemId, versionId)
    ).url;
  } catch (error) {
    return { error: messageOf(error) };
  }
  redirect(url);
}

/** Archives one of the organization's items: final, its versions kept. */
export async function archiveItemAction(
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
): Promise<FormState> {
  const path = itemPath(organizationId, kind, itemId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await archiveCatalogItem(accessToken, organizationId, kind, itemId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/catalog"));
  return { saved: true };
}

/** Offers one of the organization's items to another organization, by its ID. */
export async function shareItemAction(
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = itemPath(organizationId, kind, itemId);
  const { accessToken } = await requireAdmin(organizationId, path);
  const recipient = shareRecipient(
    textOf(form, "organizationId"),
    organizationId,
  );
  if ("error" in recipient) {
    return { error: recipient.error, values: valuesOf(form) };
  }
  try {
    await shareCatalogItem(
      accessToken,
      organizationId,
      kind,
      itemId,
      recipient.organizationId,
    );
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  revalidatePath(path);
  return { saved: true };
}

/** Ends a share: the other organization no longer sees or uses the item. */
export async function revokeShareAction(
  organizationId: string,
  kind: CatalogKind,
  itemId: string,
  shareId: string,
): Promise<FormState> {
  const path = itemPath(organizationId, kind, itemId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await revokeCatalogShare(
      accessToken,
      organizationId,
      kind,
      itemId,
      shareId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return { saved: true };
}

/** Accepts or declines an item another organization offered this one. */
export async function decideShareAction(
  organizationId: string,
  shareId: string,
  decision: "accept" | "decline",
): Promise<FormState> {
  const path = sharePath(organizationId, shareId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await decideCatalogShare(accessToken, organizationId, shareId, decision);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/catalog"));
  return { saved: true };
}
