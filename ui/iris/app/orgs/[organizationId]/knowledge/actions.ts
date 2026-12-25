"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  archiveKnowledgeResource,
  createKnowledgeResource,
  createKnowledgeVersion,
  decideKnowledgeVersion,
  deleteKnowledgeResource,
  importConcepts,
  publishKnowledgeVersion,
  setKnowledgeScopes,
  setKnowledgeStewards,
  submitKnowledgeVersion,
  updateKnowledgeResource,
  updateKnowledgeVersion,
  withdrawKnowledgeVersion,
} from "@/lib/api/episteme";
import { messageOf as baseMessageOf } from "@/lib/api/messages";
import { requireOrganization } from "@/lib/auth/current";
import {
  conceptFieldsFromForm,
  conceptImportFromForm,
  resourceFromForm,
  scopesFromForm,
  stewardsFromForm,
  tagsFromText,
} from "@/lib/episteme";
import { valuesOf } from "@/lib/forms";

/** What a form shows after a submit. */
export interface FormState {
  error?: string;
  notice?: string;
  values?: Record<string, string>;
}

/** A resource, with its `version` as read (for `If-Match`). */
export interface ResourceRef {
  organizationId: string;
  resourceId: string;
  version?: number;
}

/** A version of a resource, with a draft's `revision` as read. */
export interface VersionRef {
  organizationId: string;
  resourceId: string;
  versionId: string;
  revision?: number;
}

const listPath = (organizationId: string) =>
  `/orgs/${organizationId}/knowledge`;
const resourcePath = (ref: { organizationId: string; resourceId: string }) =>
  `${listPath(ref.organizationId)}/${ref.resourceId}`;

const messageOf = (error: unknown) =>
  baseMessageOf(error, {
    FORBIDDEN:
      "You aren't allowed to do that with this knowledge: its stewards (owners and maintainers for drafts, approvers for decisions), or the organization's owners and admins, are.",
    VERSION_MISMATCH:
      "Someone changed it while you were looking. Reload the page and try again.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    PROJECT_ARCHIVED: "Its project is archived: it can't change.",
    DEPARTMENT_ARCHIVED: "Its department is archived: it can't change.",
    INVALID_TRANSITION: "That isn't possible in the version's state.",
    DRAFT_EXISTS:
      "It already has a version in draft or in review: finish or withdraw that one first.",
    NOT_A_DRAFT: "Only a draft can be changed or submitted.",
    NOT_IN_REVIEW: "The version isn't in review any more.",
    NOT_APPROVED: "Only an approved version can be published.",
    RESOURCE_ARCHIVED: "It's archived: it can't change.",
    RESOURCE_PUBLISHED:
      "It was published once, so it can't be deleted: archive it instead.",
    OWNER_REQUIRED: "Name at least one owner.",
    UNKNOWN_PERSON: "A steward isn't an active person of the organization.",
    UNKNOWN_VERSION: "That version isn't one of this resource's.",
    UNKNOWN_CONCEPT:
      "A concept it names isn't published, or can't be named from here (a project's or department's concepts are only theirs).",
    CONCEPT_CYCLE:
      "Its broader concepts lead back to it: a concept can't be a kind of itself.",
    CONCEPT_LABEL_TAKEN:
      "Another concept with the same owner and an overlapping scope already has this term.",
    CONCEPT_IN_USE:
      "Published concepts name it as broader: their next versions have to drop it first.",
  });

const text = (values: Record<string, string>, name: string) =>
  (values[name] ?? "").trim() || null;

/** A new resource with its first draft; then on to it. */
export async function createResourceAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    organizationId,
    `${listPath(organizationId)}/new`,
  );
  const values = valuesOf(form);
  const parsed = resourceFromForm(values);
  if ("error" in parsed) return { error: parsed.error, values };
  let resourceId: string;
  try {
    resourceId = (
      await createKnowledgeResource(
        session.accessToken,
        organizationId,
        parsed.request,
      )
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(resourcePath({ organizationId, resourceId }));
}

/**
 * Saves a draft: the open one changed in place (`versionId`, with its
 * revision), or a new one starting from `basedOnVersionId`.
 */
export async function saveDraftAction(
  ref: {
    organizationId: string;
    resourceId: string;
    versionId?: string;
    revision?: number;
  },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${resourcePath(ref)}/edit`,
  );
  const values = valuesOf(form);
  const content = values.content ?? "";
  let fields: ReturnType<typeof conceptFieldsFromForm> | null = null;
  if (values.knowledgeType === "concept") {
    fields = conceptFieldsFromForm(values);
    if ("error" in fields) return { error: fields.error, values };
  } else if (!content.trim())
    return { error: "Write its content (Markdown).", values };
  const conceptFields =
    fields && "fields" in fields ? { fields: fields.fields } : {};
  const changeSummary = text(values, "changeSummary");
  try {
    if (ref.versionId) {
      await updateKnowledgeVersion(
        session.accessToken,
        ref.organizationId,
        ref.resourceId,
        ref.versionId,
        { content, changeSummary, ...conceptFields },
        ref.revision,
      );
    } else {
      await createKnowledgeVersion(
        session.accessToken,
        ref.organizationId,
        ref.resourceId,
        {
          content,
          changeSummary,
          ...conceptFields,
          basedOnVersionId: text(values, "basedOnVersionId"),
        },
      );
    }
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(resourcePath(ref));
}

/** A new draft with an earlier version's content (a restore); then on to editing it. */
export async function restoreVersionAction(
  ref: VersionRef,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    resourcePath(ref),
  );
  try {
    await createKnowledgeVersion(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      { basedOnVersionId: ref.versionId, content: null },
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  redirect(`${resourcePath(ref)}/edit`);
}

export async function submitVersionAction(
  ref: VersionRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    resourcePath(ref),
  );
  try {
    await submitKnowledgeVersion(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      ref.versionId,
      text(valuesOf(form), "comment"),
      ref.revision,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return { notice: "Submitted for review." };
}

export async function withdrawVersionAction(
  ref: VersionRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    resourcePath(ref),
  );
  try {
    await withdrawKnowledgeVersion(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      ref.versionId,
      text(valuesOf(form), "comment"),
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return { notice: "Withdrawn: it's a draft again." };
}

/** Approve, ask for changes or reject (a comment needed for the last two). */
export async function decideVersionAction(
  ref: VersionRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    resourcePath(ref),
  );
  const values = valuesOf(form);
  const decision = values.decision;
  const comment = text(values, "comment");
  if (
    decision !== "approve" &&
    decision !== "reject" &&
    decision !== "request_changes"
  )
    return { error: "Choose a decision.", values };
  if (decision !== "approve" && !comment)
    return {
      error: "Say why: a comment is needed to reject or to ask for changes.",
      values,
    };
  try {
    await decideKnowledgeVersion(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      ref.versionId,
      { decision, comment },
      ref.revision,
    );
  } catch (error) {
    return { error: messageOf(error), values };
  }
  refresh();
  return {
    notice:
      decision === "approve"
        ? "Approved: it can be published."
        : decision === "reject"
          ? "Rejected."
          : "Sent back for changes.",
  };
}

export async function publishVersionAction(
  ref: VersionRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    resourcePath(ref),
  );
  try {
    await publishKnowledgeVersion(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      ref.versionId,
      text(valuesOf(form), "comment"),
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return { notice: "Published: it's the authoritative version now." };
}

/** Title, description and tags. */
export async function updateResourceAction(
  ref: ResourceRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${resourcePath(ref)}/settings`,
  );
  const values = valuesOf(form);
  const title = (values.title ?? "").trim();
  if (!title) return { error: "Give it a title.", values };
  const tags = tagsFromText(values.tags);
  if ("error" in tags) return { error: tags.error, values };
  try {
    await updateKnowledgeResource(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      { title, description: text(values, "description"), tags: tags.tags },
      ref.version,
    );
  } catch (error) {
    return { error: messageOf(error), values };
  }
  refresh();
  return { notice: "Saved." };
}

export async function setScopesAction(
  ref: ResourceRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${resourcePath(ref)}/settings`,
  );
  try {
    await setKnowledgeScopes(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      { scopes: scopesFromForm(valuesOf(form)) },
      ref.version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return { notice: "Saved." };
}

export async function setStewardsAction(
  ref: ResourceRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${resourcePath(ref)}/settings`,
  );
  const values = valuesOf(form);
  const stewards = stewardsFromForm(values);
  if ("error" in stewards) return { error: stewards.error, values };
  try {
    await setKnowledgeStewards(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      { stewards: stewards.stewards },
      ref.version,
    );
  } catch (error) {
    return { error: messageOf(error), values };
  }
  refresh();
  return { notice: "Saved." };
}

export async function archiveResourceAction(
  ref: ResourceRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${resourcePath(ref)}/settings`,
  );
  try {
    await archiveKnowledgeResource(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      text(valuesOf(form), "reason"),
      ref.version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return { notice: "Archived." };
}

/** Only one never published; then back to the list. */
export async function deleteResourceAction(
  ref: ResourceRef,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${resourcePath(ref)}/settings`,
  );
  try {
    await deleteKnowledgeResource(
      session.accessToken,
      ref.organizationId,
      ref.resourceId,
      ref.version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  redirect(listPath(ref.organizationId));
}

/** What the import made: drafts created and entries skipped. */
export interface ImportState extends FormState {
  created?: { resourceId: string; prefLabel: string; source: string; unresolved?: string[] }[];
  skipped?: { source: string; detail: string }[];
}

/** A glossary (CSV or SKOS in JSON-LD) as concept drafts, each reviewed as usual. */
export async function importConceptsAction(
  organizationId: string,
  _state: ImportState,
  form: FormData,
): Promise<ImportState> {
  const session = await requireOrganization(
    organizationId,
    `${listPath(organizationId)}/concepts/import`,
  );
  const values = valuesOf(form);
  const parsed = conceptImportFromForm(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    const result = await importConcepts(
      session.accessToken,
      organizationId,
      parsed.request,
    );
    refresh();
    return {
      notice: `${result.created.length} concept draft${result.created.length === 1 ? "" : "s"} made, ${result.skipped.length} skipped.`,
      created: result.created.map((entry) => ({
        ...entry,
        unresolved: entry.unresolved ?? undefined,
      })),
      skipped: result.skipped,
    };
  } catch (error) {
    return { error: messageOf(error), values };
  }
}
