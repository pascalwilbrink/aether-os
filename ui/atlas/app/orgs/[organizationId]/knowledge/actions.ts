"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  archiveKnowledgeResource,
  createKnowledgeResource,
  createKnowledgeVersion,
  decideKnowledgeVersion,
  deleteKnowledgeResource,
  publishKnowledgeVersion,
  setKnowledgeScopes,
  setKnowledgeStewards,
  submitKnowledgeVersion,
  updateKnowledgeResource,
  updateKnowledgeVersion,
  withdrawKnowledgeVersion,
  type KnowledgeDecision,
} from "@/lib/api/episteme";
import { messageOf } from "@/lib/api/messages";
import { requireAdmin } from "@/lib/auth/current";
import { optionalTextOf, textOf, valuesOf, type FormState } from "@/lib/forms";
import {
  contentOf,
  resourceFrom,
  scopesFrom,
  stewardsFrom,
  tagsFrom,
} from "@/lib/knowledge";
import { orgPath } from "@/lib/pages";

// Each Server Function checks the person itself: it's its own endpoint.

const pathOf = (organizationId: string, resourceId: string) =>
  orgPath(organizationId, `/knowledge/${resourceId}`);

/** A change to one resource, made with the person's token; then its page again. */
async function change(
  organizationId: string,
  resourceId: string,
  act: (token: string) => Promise<unknown>,
): Promise<FormState> {
  const path = pathOf(organizationId, resourceId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await act(accessToken);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return { saved: true };
}

export async function createResourceAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/knowledge/new"),
  );
  const body = resourceFrom(form);
  if ("error" in body) return { error: body.error, values: valuesOf(form) };
  let id: string;
  try {
    id = (await createKnowledgeResource(accessToken, organizationId, body)).id;
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  redirect(pathOf(organizationId, id));
}

/** Saves the draft being written (`draft`), or starts one from a version. */
export async function saveDraftAction(
  organizationId: string,
  resourceId: string,
  target: { draft: string; revision: number } | { basedOnVersionId: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = pathOf(organizationId, resourceId);
  const { accessToken } = await requireAdmin(organizationId, `${path}/edit`);
  const body = {
    content: contentOf(form),
    changeSummary: optionalTextOf(form, "changeSummary"),
  };
  if (!body.content.trim()) {
    return { error: "Write what it says.", values: valuesOf(form) };
  }
  let id: string;
  try {
    const saved =
      "draft" in target
        ? await updateKnowledgeVersion(
            accessToken,
            organizationId,
            resourceId,
            target.draft,
            target.revision,
            body,
          )
        : await createKnowledgeVersion(
            accessToken,
            organizationId,
            resourceId,
            {
              ...body,
              basedOnVersionId: target.basedOnVersionId,
            },
          );
    id = saved.id;
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  redirect(`${path}?version=${id}`);
}

/** A new draft with an older version's content. */
export async function restoreVersionAction(
  organizationId: string,
  resourceId: string,
  versionId: string,
  number: number,
): Promise<FormState> {
  const path = pathOf(organizationId, resourceId);
  const { accessToken } = await requireAdmin(organizationId, path);
  let id: string;
  try {
    id = (
      await createKnowledgeVersion(accessToken, organizationId, resourceId, {
        basedOnVersionId: versionId,
        changeSummary: `Back to version ${number}`,
      })
    ).id;
  } catch (error) {
    return { error: messageOf(error) };
  }
  redirect(`${path}?version=${id}#content`);
}

export async function submitVersionAction(
  organizationId: string,
  resourceId: string,
  versionId: string,
  revision: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  return change(organizationId, resourceId, (token) =>
    submitKnowledgeVersion(
      token,
      organizationId,
      resourceId,
      versionId,
      revision,
      optionalTextOf(form, "comment"),
    ),
  );
}

export async function withdrawVersionAction(
  organizationId: string,
  resourceId: string,
  versionId: string,
): Promise<FormState> {
  return change(organizationId, resourceId, (token) =>
    withdrawKnowledgeVersion(token, organizationId, resourceId, versionId),
  );
}

const DECISIONS: KnowledgeDecision[] = ["approve", "reject", "request_changes"];

/** The pressed button is the decision; all but approving need a comment. */
export async function decideVersionAction(
  organizationId: string,
  resourceId: string,
  versionId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const decision = DECISIONS.find((d) => d === textOf(form, "decision"));
  const comment = optionalTextOf(form, "comment");
  if (!decision) return { error: "Choose what to do with it." };
  if (decision !== "approve" && !comment) {
    return { error: "Say why, so its author knows what to change." };
  }
  const state = await change(organizationId, resourceId, (token) =>
    decideKnowledgeVersion(
      token,
      organizationId,
      resourceId,
      versionId,
      decision,
      comment,
    ),
  );
  return state.error ? { ...state, values: valuesOf(form) } : state;
}

export async function publishVersionAction(
  organizationId: string,
  resourceId: string,
  versionId: string,
): Promise<FormState> {
  return change(organizationId, resourceId, (token) =>
    publishKnowledgeVersion(token, organizationId, resourceId, versionId),
  );
}

export async function updateDetailsAction(
  organizationId: string,
  resourceId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const tags = tagsFrom(textOf(form, "tags"));
  if ("error" in tags) return { error: tags.error, values: valuesOf(form) };
  const state = await change(organizationId, resourceId, (token) =>
    updateKnowledgeResource(token, organizationId, resourceId, version, {
      title: textOf(form, "title"),
      description: optionalTextOf(form, "description"),
      tags,
    }),
  );
  return state.error ? { ...state, values: valuesOf(form) } : state;
}

export async function setStewardsAction(
  organizationId: string,
  resourceId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const stewards = stewardsFrom(form);
  if ("error" in stewards) return { error: stewards.error };
  return change(organizationId, resourceId, (token) =>
    setKnowledgeStewards(token, organizationId, resourceId, version, stewards),
  );
}

export async function setScopesAction(
  organizationId: string,
  resourceId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  return change(organizationId, resourceId, (token) =>
    setKnowledgeScopes(
      token,
      organizationId,
      resourceId,
      version,
      scopesFrom(form),
    ),
  );
}

export async function archiveResourceAction(
  organizationId: string,
  resourceId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  return change(organizationId, resourceId, (token) =>
    archiveKnowledgeResource(
      token,
      organizationId,
      resourceId,
      version,
      optionalTextOf(form, "reason"),
    ),
  );
}

export async function deleteResourceAction(
  organizationId: string,
  resourceId: string,
  version: number,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    pathOf(organizationId, resourceId),
  );
  try {
    await deleteKnowledgeResource(
      accessToken,
      organizationId,
      resourceId,
      version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  redirect(orgPath(organizationId, "/knowledge"));
}
