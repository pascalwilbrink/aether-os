"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  agentRequest,
  draftFromVersion,
  editPlan,
  emptyDraft,
  type AgentDraft,
  type AgentStep,
} from "@/lib/agent-draft";
import {
  archiveAgent,
  createAgent,
  createAgentVersion,
  getAgent,
  listAgentVersions,
  publishAgentVersion,
} from "@/lib/api/agora";
import { messageOf } from "@/lib/api/messages";
import {
  getAgentPlacement,
  updateAgentPlacement,
  type AgentPlacementRequest,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import type { FormState } from "@/lib/forms";
import { orgPath } from "@/lib/pages";

/** What the wizard shows after a submit. */
export interface CreateAgentState {
  error?: string;
  /** The step to go back to for the problem. */
  step?: AgentStep;
  /** Set when the agent was made but something after it wasn't: its page. */
  agentId?: string;
}

/** The wizard's draft, sent as JSON (`draft`); anything missing takes its empty value. */
function draftOf(form: FormData): AgentDraft {
  try {
    return {
      ...emptyDraft(),
      ...(JSON.parse(String(form.get("draft") ?? "{}")) as Partial<AgentDraft>),
    };
  } catch {
    return emptyDraft();
  }
}

/**
 * Creates an agent (`agent:write`) and its first version (Agora checks its
 * model against Pylon, its tool servers against Hephaestus and its skills),
 * published at once when asked (`agent:publish`), then opens the agent's
 * page. A version refused after the agent was made says so, with the agent.
 */
export async function createAgentAction(
  organizationId: string,
  _state: CreateAgentState,
  form: FormData,
): Promise<CreateAgentState> {
  const path = orgPath(organizationId, "/agents");
  const { accessToken: token } = await requireAdmin(organizationId, path);
  const result = agentRequest(draftOf(form));
  if ("error" in result) return result;
  const { agent, version, publish } = result.request;

  let agentId: string;
  try {
    agentId = (await createAgent(token, organizationId, agent)).id;
  } catch (error) {
    return { error: messageOf(error), step: "identity" };
  }
  let versionId: string;
  try {
    versionId = (
      await createAgentVersion(token, organizationId, agentId, version)
    ).id;
  } catch (error) {
    return {
      error: `${agent.name} was created, but its first version was refused: ${messageOf(error)} Open it to write one.`,
      agentId,
    };
  }
  if (publish) {
    try {
      await publishAgentVersion(token, organizationId, agentId, versionId);
    } catch (error) {
      return {
        error: `${agent.name} was created with a draft version, but it wasn't published: ${messageOf(error)}`,
        agentId,
      };
    }
  }
  redirect(`${path}/${agentId}`);
}

/**
 * Saves an edited agent: its name and description when they changed
 * (`PUT`), a new version when its configuration changed (versions never
 * change; published at once when asked, the one before then deprecated),
 * or publishing its current draft when only that was asked (`editPlan`,
 * against the current version read here). Goes to the Versions tab, or the
 * overview when only the identity changed.
 */
export async function saveAgentAction(
  organizationId: string,
  agentId: string,
  _state: CreateAgentState,
  form: FormData,
): Promise<CreateAgentState> {
  const path = orgPath(organizationId, `/agents/${agentId}`);
  const { accessToken: token } = await requireAdmin(organizationId, path);
  const edited = draftOf(form);
  const result = agentRequest(edited);
  if ("error" in result) return result;
  const { agent: identity, version, publish } = result.request;

  let plan;
  let currentId: string | null;
  try {
    const [agent, versions] = await Promise.all([
      getAgent(token, organizationId, agentId),
      listAgentVersions(token, organizationId, agentId),
    ]);
    const current =
      versions.find((v) => v.id === agent.latestVersionId) ??
      [...versions].sort((a, b) => b.version - a.version)[0] ??
      null;
    currentId = current?.id ?? null;
    plan = editPlan(
      draftFromVersion(agent, current),
      current?.status ?? null,
      edited,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  if (!plan) return { error: "Nothing changed." };

  // Agora has no endpoint for changing an agent's name or description yet.
  if (plan.rename) {
    return {
      error:
        "An agent's name and description can't be changed yet: Agora has no way to do it.",
      step: "identity",
    };
  }
  if (plan.newVersion) {
    let created: { id: string; version: number };
    try {
      created = await createAgentVersion(
        token,
        organizationId,
        agentId,
        version,
      );
    } catch (error) {
      revalidatePath(path);
      return {
        error: `The new version was refused: ${messageOf(error)}`,
        step: "configuration",
      };
    }
    if (publish) {
      try {
        await publishAgentVersion(token, organizationId, agentId, created.id);
      } catch (error) {
        revalidatePath(path);
        return {
          error: `Version ${created.version} was saved as a draft, but not published: ${messageOf(error)}`,
        };
      }
    }
  } else if (plan.publishCurrent && currentId) {
    try {
      await publishAgentVersion(token, organizationId, agentId, currentId);
    } catch (error) {
      revalidatePath(path);
      return { error: `The draft wasn't published: ${messageOf(error)}` };
    }
  }
  revalidatePath(path);
  redirect(
    plan.newVersion || plan.publishCurrent ? `${path}?tab=versions` : path,
  );
}

/** Publishes a draft (`agent:publish`); the published one before it is deprecated. */
export async function publishVersionAction(
  organizationId: string,
  agentId: string,
  versionId: string,
): Promise<FormState> {
  const path = orgPath(organizationId, `/agents/${agentId}`);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await publishAgentVersion(accessToken, organizationId, agentId, versionId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}

/** Archives the agent: no new versions or tasks; running tasks keep their version. */
export async function archiveAgentAction(
  organizationId: string,
  agentId: string,
): Promise<FormState> {
  const path = orgPath(organizationId, `/agents/${agentId}`);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await archiveAgent(accessToken, organizationId, agentId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return {};
}

/**
 * Changes part of where the agent sits (Polis, `org:manage`): its
 * department, its teams or its responsibilities. Polis takes the whole
 * placement, so the rest goes along as it is; `version` is the one the page
 * showed, and a newer one refuses the change.
 */
export async function placeAgentAction(
  organizationId: string,
  agentId: string,
  version: number,
  change: Partial<AgentPlacementRequest>,
): Promise<FormState> {
  const path = orgPath(organizationId, `/agents/${agentId}`);
  const { accessToken } = await requireAdmin(
    organizationId,
    `${path}?tab=organization`,
  );
  try {
    const { departmentId, teamIds, responsibilities } = await getAgentPlacement(
      accessToken,
      organizationId,
      agentId,
    );
    await updateAgentPlacement(accessToken, organizationId, agentId, version, {
      departmentId,
      teamIds,
      responsibilities,
      ...change,
    });
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  return { saved: true };
}
