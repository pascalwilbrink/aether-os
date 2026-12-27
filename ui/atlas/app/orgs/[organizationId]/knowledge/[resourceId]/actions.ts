"use server";

import { revalidatePath } from "next/cache";

import {
  archiveKnowledgeResource,
  setKnowledgeScopes,
  setKnowledgeStewards,
} from "@/lib/api/episteme";
import { messageOf } from "@/lib/api/messages";
import { requireAdmin } from "@/lib/auth/current";
import { textOf, type FormState } from "@/lib/forms";
import { scopesFrom, stewardsFrom } from "@/lib/governance";
import { orgPath } from "@/lib/pages";

// Each change is sent with the resource's version the page showed
// (`If-Match`): Episteme refuses it when someone changed the resource since.

const changed = (organizationId: string): FormState => {
  revalidatePath(orgPath(organizationId, "/knowledge"), "layout");
  revalidatePath(orgPath(organizationId, "/reviews"));
  return { saved: true };
};

export async function setStewardsAction(
  organizationId: string,
  resourceId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, `/knowledge/${resourceId}`),
  );
  const result = stewardsFrom(textOf(form, "stewards"));
  if ("error" in result) return { error: result.error };
  try {
    await setKnowledgeStewards(
      accessToken,
      organizationId,
      resourceId,
      result.stewards,
      version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  return changed(organizationId);
}

export async function setScopesAction(
  organizationId: string,
  resourceId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, `/knowledge/${resourceId}`),
  );
  try {
    await setKnowledgeScopes(
      accessToken,
      organizationId,
      resourceId,
      scopesFrom(form.entries()),
      version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  return changed(organizationId);
}

export async function archiveAction(
  organizationId: string,
  resourceId: string,
  version: number,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, `/knowledge/${resourceId}`),
  );
  const reason = textOf(form, "reason");
  if (reason.length > 2000)
    return { error: "Keep the reason under 2,000 characters." };
  try {
    await archiveKnowledgeResource(
      accessToken,
      organizationId,
      resourceId,
      reason || null,
      version,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  return changed(organizationId);
}
