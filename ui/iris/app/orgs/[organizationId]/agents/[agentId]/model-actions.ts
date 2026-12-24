"use server";

import { refresh } from "next/cache";

import type { BudgetFormState } from "@/app/components/budget";
import type { KeyFormState } from "@/app/components/model-key-form";
import { deleteModelKey, setAgentBudget, setModelKey } from "@/lib/api/pylon";
import { ApiError } from "@/lib/api/http";
import { messageOf } from "@/lib/api/messages";
import { requireOrganization } from "@/lib/auth/current";
import { parseLimit } from "@/lib/budgets";
import { isProvider, keyFromForm } from "@/lib/model-keys";

/**
 * An agent's own budget and provider keys (Pylon). The organization's are
 * managed in Atlas (Models & providers).
 */
export interface AgentKeyRef {
  organizationId: string;
  agentId: string;
  provider: string;
}

const agentPath = (organizationId: string, agentId: string) =>
  `/orgs/${organizationId}/agents/${agentId}`;

function keyMessageOf(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "Pylon can't be reached right now. Try again in a moment.";
  }
  if (error.status === 503) {
    // Pylon says why: OpenBao not configured, refusing its token, or not answering.
    return (
      error.message || "Keys can't be stored right now. Try again in a moment."
    );
  }
  return messageOf(error, {
    FORBIDDEN: "Only the organization's owners and admins set provider keys.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
  });
}

/** Sets (or removes) an agent's monthly limit, over all its projects (`org:manage`). */
export async function setAgentBudgetAction(
  ref: { organizationId: string; agentId: string },
  _state: BudgetFormState,
  form: FormData,
): Promise<BudgetFormState> {
  const { organizationId, agentId } = ref;
  const session = await requireOrganization(
    organizationId,
    agentPath(organizationId, agentId),
  );
  const limit = String(form.get("limit") ?? "");
  const parsed = parseLimit(limit);
  if ("error" in parsed) {
    return { error: parsed.error, limit };
  }
  try {
    await setAgentBudget(
      session.accessToken,
      organizationId,
      agentId,
      parsed.limitUsd,
    );
  } catch (error) {
    return {
      error: messageOf(error, {
        FORBIDDEN:
          "Only the organization's owners and admins set an agent's budget.",
        ORGANIZATION_SUSPENDED: "The organization is suspended.",
      }),
      limit,
    };
  }
  refresh();
  return {
    notice: parsed.limitUsd === null ? "The limit is removed." : "Saved.",
  };
}

/** Stores (or replaces) the agent's own key for a provider; it's never shown again. */
export async function setAgentModelKeyAction(
  ref: AgentKeyRef,
  _state: KeyFormState,
  form: FormData,
): Promise<KeyFormState> {
  const session = await requireOrganization(
    ref.organizationId,
    agentPath(ref.organizationId, ref.agentId),
  );
  if (!isProvider(ref.provider)) {
    return { error: "Unknown provider." };
  }
  const key = keyFromForm(ref.provider, {
    apiKey: String(form.get("apiKey") ?? ""),
    baseUrl: form.has("baseUrl") ? String(form.get("baseUrl")) : undefined,
  });
  if ("error" in key) {
    return { error: key.error };
  }
  try {
    await setModelKey(
      session.accessToken,
      ref.organizationId,
      ref.provider,
      key.body,
      ref.agentId,
    );
  } catch (error) {
    return { error: keyMessageOf(error) };
  }
  refresh();
  return {
    notice: "Saved. The key is stored securely and won't be shown again.",
  };
}

/** Removes the agent's own key: it uses the organization's again. */
export async function deleteAgentModelKeyAction(
  ref: AgentKeyRef,
): Promise<{ error?: string }> {
  const session = await requireOrganization(
    ref.organizationId,
    agentPath(ref.organizationId, ref.agentId),
  );
  try {
    await deleteModelKey(
      session.accessToken,
      ref.organizationId,
      ref.provider,
      ref.agentId,
    );
  } catch (error) {
    return { error: keyMessageOf(error) };
  }
  refresh();
  return {};
}
