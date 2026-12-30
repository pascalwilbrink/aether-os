"use server";

import { revalidatePath } from "next/cache";

import {
  createKnowledgeCategory,
  deleteKnowledgeCategory,
  deleteKnowledgeReviewRules,
  deleteKnowledgeTypeSchema,
  setKnowledgeReviewRules,
  setKnowledgeTypeSchema,
  updateKnowledgeCategory,
} from "@/lib/api/episteme";
import { messageOf } from "@/lib/api/messages";
import { requireAdmin } from "@/lib/auth/current";
import { optionalTextOf, textOf, valuesOf, type FormState } from "@/lib/forms";
import { orgPath } from "@/lib/pages";
import { fieldsFrom } from "@/lib/taxonomy";

// Episteme checks `org:knowledge:govern` (owners and admins) and every rule
// again; changes carry the version the page showed (`If-Match`).

const changed = (organizationId: string): FormState => {
  revalidatePath(orgPath(organizationId, "/taxonomy"));
  revalidatePath(orgPath(organizationId, "/knowledge"), "layout");
  return { saved: true };
};

const token = async (organizationId: string) =>
  (await requireAdmin(organizationId, orgPath(organizationId, "/taxonomy")))
    .accessToken;

const categoryFrom = (form: FormData) => ({
  name: textOf(form, "name"),
  description: optionalTextOf(form, "description"),
  parentId: optionalTextOf(form, "parentId"),
});

export async function createCategoryAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const accessToken = await token(organizationId);
  const body = categoryFrom(form);
  if (!body.name)
    return { error: "Give the category a name.", values: valuesOf(form) };
  try {
    await createKnowledgeCategory(accessToken, organizationId, body);
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  return changed(organizationId);
}

export async function updateCategoryAction(
  organizationId: string,
  categoryId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const accessToken = await token(organizationId);
  const body = categoryFrom(form);
  if (!body.name)
    return { error: "Give the category a name.", values: valuesOf(form) };
  try {
    await updateKnowledgeCategory(
      accessToken,
      organizationId,
      categoryId,
      body,
      version,
    );
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  return changed(organizationId);
}

export async function deleteCategoryAction(
  organizationId: string,
  categoryId: string,
  version: number,
): Promise<FormState> {
  const accessToken = await token(organizationId);
  try {
    await deleteKnowledgeCategory(
      accessToken,
      organizationId,
      categoryId,
      version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  return changed(organizationId);
}

export async function setSchemaAction(
  organizationId: string,
  knowledgeType: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const accessToken = await token(organizationId);
  const result = fieldsFrom(textOf(form, "fields"));
  if ("error" in result) return { error: result.error };
  try {
    if (result.fields.length === 0) {
      await deleteKnowledgeTypeSchema(
        accessToken,
        organizationId,
        knowledgeType,
      );
    } else {
      await setKnowledgeTypeSchema(
        accessToken,
        organizationId,
        knowledgeType,
        result.fields,
        version,
      );
    }
  } catch (error) {
    return { error: messageOf(error) };
  }
  return changed(organizationId);
}

/**
 * A kind's review rules: approvals (0 to 3), whether the author may approve,
 * whether agents may draft. `reset` deletes them, back to the defaults.
 */
export async function setReviewRulesAction(
  organizationId: string,
  knowledgeType: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const accessToken = await token(organizationId);
  const approvals = Number(textOf(form, "approvalsRequired"));
  if (!Number.isInteger(approvals) || approvals < 0 || approvals > 3) {
    return { error: "Approvals are 0 to 3.", values: valuesOf(form) };
  }
  try {
    if (textOf(form, "intent") === "reset") {
      await deleteKnowledgeReviewRules(
        accessToken,
        organizationId,
        knowledgeType,
      );
    } else {
      await setKnowledgeReviewRules(
        accessToken,
        organizationId,
        knowledgeType,
        {
          approvalsRequired: approvals,
          authorMayApprove: form.get("authorMayApprove") === "on",
          agentsMayDraft: form.get("agentsMayDraft") === "on",
        },
        version,
      );
    }
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  return changed(organizationId);
}
