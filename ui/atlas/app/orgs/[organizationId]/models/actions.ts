"use server";

import { revalidatePath } from "next/cache";

import { parseLimit } from "@/lib/budgets";
import { isProvider, keyFromForm } from "@/lib/model-keys";
import { ApiError } from "@/lib/api/http";
import { messageOf } from "@/lib/api/messages";
import {
  deleteModelKey,
  setModelKey,
  setOrganizationBudget,
} from "@/lib/api/pylon";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";

/** What the forms on this page show after a submit. */
export interface NoticeFormState {
  error?: string;
  notice?: string;
  /** The limit submitted, shown again after a refused submit. */
  limit?: string;
}

const pagePath = (organizationId: string) => orgPath(organizationId, "/models");

/** Pylon's refusal in words: why it can't store keys (OpenBao) comes from Pylon itself. */
function pylonMessage(error: unknown, forbidden: string): string {
  if (error instanceof ApiError) {
    if (error.status === 403 && error.code !== "ORGANIZATION_SUSPENDED")
      return forbidden;
    if (error.code === "ORGANIZATION_SUSPENDED")
      return "The organization is suspended.";
  }
  return messageOf(error);
}

/** Sets (or, left empty, removes) the organization's monthly limit (`org:manage`). */
export async function setOrganizationBudgetAction(
  organizationId: string,
  _state: NoticeFormState,
  form: FormData,
): Promise<NoticeFormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    pagePath(organizationId),
  );
  const limit = String(form.get("limit") ?? "");
  const parsed = parseLimit(limit);
  if ("error" in parsed) return { error: parsed.error, limit };
  try {
    await setOrganizationBudget(accessToken, organizationId, parsed.limitUsd);
  } catch (error) {
    return {
      error: pylonMessage(
        error,
        "Only the organization's owners and admins set its budget.",
      ),
      limit,
    };
  }
  revalidatePath(pagePath(organizationId));
  return {
    notice: parsed.limitUsd === null ? "The limit is removed." : "Saved.",
  };
}

/** Stores (or replaces) the organization's key for a provider; it's never shown again. */
export async function setModelKeyAction(
  organizationId: string,
  provider: string,
  _state: NoticeFormState,
  form: FormData,
): Promise<NoticeFormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    pagePath(organizationId),
  );
  if (!isProvider(provider)) return { error: "Unknown provider." };
  const key = keyFromForm(provider, {
    apiKey: String(form.get("apiKey") ?? ""),
    baseUrl: form.has("baseUrl") ? String(form.get("baseUrl")) : undefined,
  });
  if ("error" in key) return { error: key.error };
  try {
    await setModelKey(accessToken, organizationId, provider, key.body);
  } catch (error) {
    return {
      error: pylonMessage(
        error,
        "Only the organization's owners and admins set provider keys.",
      ),
    };
  }
  revalidatePath(pagePath(organizationId));
  return {
    notice: "Saved. The key is stored securely and won't be shown again.",
  };
}

/** Removes the organization's key for a provider: its calls use the platform's, or an agent's own. */
export async function deleteModelKeyAction(
  organizationId: string,
  provider: string,
): Promise<{ error?: string }> {
  const { accessToken } = await requireAdmin(
    organizationId,
    pagePath(organizationId),
  );
  if (!isProvider(provider)) return { error: "Unknown provider." };
  try {
    await deleteModelKey(accessToken, organizationId, provider);
  } catch (error) {
    return {
      error: pylonMessage(
        error,
        "Only the organization's owners and admins remove provider keys.",
      ),
    };
  }
  revalidatePath(pagePath(organizationId));
  return {};
}
