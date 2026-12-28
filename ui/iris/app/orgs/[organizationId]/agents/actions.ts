"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { versionFromForm } from "@/lib/agents";
import {
  archiveAgent,
  closeAgentVersionTrial,
  createAgent,
  createAgentVersion,
  openAgentVersionTrial,
  publishAgentVersion,
} from "@/lib/api/agora";
import {
  deleteRoutineCredential,
  setRoutineCredential,
} from "@/lib/api/hephaestus";
import { messageOf as baseMessageOf } from "@/lib/api/messages";
import { requireOrganization } from "@/lib/auth/current";
import { valuesOf } from "@/lib/forms";

/** What a form shows after a submit. */
export interface FormState {
  error?: string;
  notice?: string;
  /** What was submitted, so a refused form shows it again (React resets forms after an action). */
  values?: Record<string, string>;
}

/** Where an agent's page lives. */
export interface AgentRef {
  organizationId: string;
  agentId: string;
}

const agentPath = ({ organizationId, agentId }: AgentRef) =>
  `/orgs/${organizationId}/agents/${agentId}`;

const text = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();

const messageOf = (error: unknown) =>
  baseMessageOf(error, {
    FORBIDDEN:
      "You aren't allowed to do that with agents in this organization.",
    AGENT_ARCHIVED: "This agent is archived: it can't get new versions.",
    AGENT_VERSION_INVALID_TRANSITION: "Only a draft can be published.",
    AGENT_VERSION_CONFLICT:
      "Someone changed this agent at the same time. Try again.",
  });

const routineMessageOf = (error: unknown) =>
  baseMessageOf(error, {
    FORBIDDEN:
      "Only you can store your routine's token, signed in as yourself.",
    SERVICE_UNAVAILABLE:
      "Hephaestus or its secret store isn't answering: try again in a moment.",
  });

/** Creates an agent (`agent:write`), then opens it to write its first version. */
export async function createAgentAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/agents/new`,
  );
  const name = text(form, "name");
  if (!name) {
    return { error: "Give the agent a name.", values: valuesOf(form) };
  }
  let agentId: string;
  try {
    agentId = (
      await createAgent(session.accessToken, organizationId, {
        name,
        description: text(form, "description"),
      })
    ).id;
  } catch (error) {
    return { error: messageOf(error), values: valuesOf(form) };
  }
  redirect(agentPath({ organizationId, agentId }));
}

/**
 * A new version (versions never change: editing is a new one), published
 * at once when asked and allowed (`agent:publish`).
 */
export async function createVersionAction(
  ref: AgentRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, agentPath(ref));
  const fields = valuesOf(form);
  const result = versionFromForm(fields, session.sub);
  if ("error" in result) {
    return { error: result.error, values: fields };
  }
  let version: number;
  try {
    const created = await createAgentVersion(
      session.accessToken,
      ref.organizationId,
      ref.agentId,
      result.body,
    );
    version = created.version;
    if (form.get("publish") === "on") {
      try {
        await publishAgentVersion(
          session.accessToken,
          ref.organizationId,
          ref.agentId,
          created.id,
        );
      } catch (error) {
        refresh();
        return {
          error: `Version ${version} was saved as a draft, but not published: ${messageOf(error)}`,
        };
      }
    }
  } catch (error) {
    return { error: messageOf(error), values: fields };
  }
  refresh();
  return {
    notice:
      form.get("publish") === "on"
        ? `Version ${version} is published.`
        : `Version ${version} saved.`,
  };
}

/** Publishes a draft; the published one before it becomes deprecated. */
export async function publishVersionAction(
  ref: AgentRef & { versionId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, agentPath(ref));
  try {
    await publishAgentVersion(
      session.accessToken,
      ref.organizationId,
      ref.agentId,
      ref.versionId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}

/**
 * Opens a draft for evaluation (docs/skill-evolution.md, Trial versions),
 * or closes its trial: only Kriterion's evaluations run a draft, and only
 * while its trial is open.
 */
export async function setTrialAction(
  ref: AgentRef & { versionId: string; open: boolean },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, agentPath(ref));
  try {
    await (ref.open ? openAgentVersionTrial : closeAgentVersionTrial)(
      session.accessToken,
      ref.organizationId,
      ref.agentId,
      ref.versionId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}

/** Archives the agent: no new versions or tasks; existing tasks keep their version. */
export async function archiveAgentAction(ref: AgentRef): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, agentPath(ref));
  try {
    await archiveAgent(session.accessToken, ref.organizationId, ref.agentId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}

/** Where a routine's token goes: the signed-in person's own (`docs/routines.md`). */
export interface RoutineRef extends AgentRef {
  routineId: string;
}

/** Stores the person's token for their routine in Hephaestus (OpenBao): write-only. */
export async function setRoutineTokenAction(
  ref: RoutineRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, agentPath(ref));
  const value = text(form, "apiKey");
  if (!value) return { error: "Paste the routine's token." };
  try {
    await setRoutineCredential(
      session.accessToken,
      ref.organizationId,
      ref.routineId,
      value,
    );
  } catch (error) {
    return { error: routineMessageOf(error) };
  }
  refresh();
  return { notice: "Token saved." };
}

/** Removes the person's token: the routine's tasks fail until one is stored again. */
export async function deleteRoutineTokenAction(
  ref: RoutineRef,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, agentPath(ref));
  try {
    await deleteRoutineCredential(
      session.accessToken,
      ref.organizationId,
      ref.routineId,
    );
  } catch (error) {
    return { error: routineMessageOf(error) };
  }
  refresh();
  return {};
}
