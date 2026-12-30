"use server";

import { revalidatePath } from "next/cache";

import { apiKeyRequestFrom, apiKeyScopeFrom } from "@/lib/api-keys";
import { parseLimit } from "@/lib/budgets";
import { messageOf } from "@/lib/api/messages";
import { createApiKey, revokeApiKey } from "@/lib/api/pistis";
import { setApiKeyBudget } from "@/lib/api/pylon";
import { requireAdmin } from "@/lib/auth/current";
import { textOf, valuesOf, type FormState } from "@/lib/forms";
import { orgPath } from "@/lib/pages";

/** A new key's form: the key itself, once, after it was made. */
export interface ApiKeyFormState extends FormState {
  created?: { name: string; key: string };
}

const pagePath = (organizationId: string, serviceAccountId: string) =>
  orgPath(organizationId, `/members/service-accounts/${serviceAccountId}`);

/**
 * A new API key. The key comes back in this answer only (Pistis keeps a
 * hash), straight to the browser that asked: never logged, never stored.
 */
export async function createApiKeyAction(
  organizationId: string,
  serviceAccountId: string,
  _state: ApiKeyFormState,
  form: FormData,
): Promise<ApiKeyFormState> {
  const path = pagePath(organizationId, serviceAccountId);
  const { accessToken } = await requireAdmin(organizationId, path);
  const values = valuesOf(form);
  const request = apiKeyRequestFrom(
    textOf(form, "name"),
    textOf(form, "expiry"),
    new Date(),
  );
  if ("error" in request) return { error: request.error, values };
  const scope = apiKeyScopeFrom(
    textOf(form, "projectId"),
    form
      .getAll("agentIds")
      .filter((value): value is string => typeof value === "string"),
  );
  if ("error" in scope) return { error: scope.error, values };
  try {
    const created = await createApiKey(
      accessToken,
      organizationId,
      serviceAccountId,
      { ...request, ...scope },
    );
    revalidatePath(path);
    return { created: { name: created.name, key: created.key } };
  } catch (error) {
    return { error: messageOf(error), values };
  }
}

/** Revokes a key: it stops working at once (tokens it got expire within minutes). */
export async function revokeApiKeyAction(
  organizationId: string,
  serviceAccountId: string,
  apiKeyId: string,
): Promise<FormState> {
  const path = pagePath(organizationId, serviceAccountId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await revokeApiKey(accessToken, organizationId, serviceAccountId, apiKeyId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}

/**
 * Sets (or, left empty, removes) an API key's monthly limit in Pylon: the
 * agents called with the key stop answering once it's used up, until it's
 * raised or the next month starts.
 */
export async function setApiKeyBudgetAction(
  organizationId: string,
  serviceAccountId: string,
  apiKeyId: string,
  _state: { error?: string; notice?: string; limit?: string },
  form: FormData,
): Promise<{ error?: string; notice?: string; limit?: string }> {
  const path = pagePath(organizationId, serviceAccountId);
  const { accessToken } = await requireAdmin(organizationId, path);
  const limit = String(form.get("limit") ?? "");
  const parsed = parseLimit(limit);
  if ("error" in parsed) return { error: parsed.error, limit };
  try {
    await setApiKeyBudget(
      accessToken,
      organizationId,
      apiKeyId,
      parsed.limitUsd,
    );
  } catch (error) {
    return { error: messageOf(error), limit };
  }
  revalidatePath(path);
  return {
    notice: parsed.limitUsd === null ? "The limit is removed." : "Saved.",
  };
}
