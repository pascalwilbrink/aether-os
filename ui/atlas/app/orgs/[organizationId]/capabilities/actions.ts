"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ApiError } from "@/lib/api/http";
import { messageOf } from "@/lib/api/messages";
import {
  createToolServer,
  deleteToolServer,
  deleteToolServerCredential,
  setToolServerCredential,
  updateToolServer,
} from "@/lib/api/hephaestus";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";
import { credentialFromForm, toolServerFromForm } from "@/lib/tool-servers";

/** What a tool server's forms show after a submit. */
export interface ToolServerFormState {
  error?: string;
  notice?: string;
  /** What was typed, shown again after a refused submit. */
  values?: Record<string, string>;
}

const listPath = (organizationId: string) =>
  orgPath(organizationId, "/capabilities");
const serverPath = (organizationId: string, toolServerId: string) =>
  orgPath(organizationId, `/capabilities/tool-servers/${toolServerId}`);

const textValues = (form: FormData): Record<string, string> =>
  Object.fromEntries(
    [...form.entries()].filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );

/** Hephaestus's refusal in words (why it can't reach OpenBao or the server comes from Hephaestus). */
function hephaestusMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "ORGANIZATION_SUSPENDED")
      return "The organization is suspended.";
    if (error.code === "TOOL_SERVER_ALREADY_EXISTS")
      return "A tool server with this name exists already.";
    // Hephaestus says what's wrong with the URL or authentication.
    if (error.code === "TOOL_SERVER_INVALID") return error.message;
    if (error.status === 403) {
      return "Only the organization's owners and admins manage tool servers and their credentials.";
    }
  }
  return messageOf(error);
}

/** Registers a tool server (`org:manage`), then opens its page. */
export async function createToolServerAction(
  organizationId: string,
  _state: ToolServerFormState,
  form: FormData,
): Promise<ToolServerFormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    listPath(organizationId),
  );
  const values = textValues(form);
  const request = toolServerFromForm(values, { creating: true });
  if ("error" in request) return { error: request.error, values };
  let toolServerId: string;
  try {
    toolServerId = (
      await createToolServer(accessToken, organizationId, request.body)
    ).id;
  } catch (error) {
    return { error: hephaestusMessage(error), values };
  }
  revalidatePath(listPath(organizationId));
  redirect(serverPath(organizationId, toolServerId));
}

/** Changes its description, URL or authentication (the name stays). */
export async function updateToolServerAction(
  organizationId: string,
  toolServerId: string,
  _state: ToolServerFormState,
  form: FormData,
): Promise<ToolServerFormState> {
  const path = serverPath(organizationId, toolServerId);
  const { accessToken } = await requireAdmin(organizationId, path);
  const values = textValues(form);
  const request = toolServerFromForm(values, { creating: false });
  if ("error" in request) return { error: request.error, values };
  const { description, url, auth } = request.body;
  try {
    const updated = await updateToolServer(
      accessToken,
      organizationId,
      toolServerId,
      {
        description: description ?? "",
        url,
        auth,
      },
    );
    revalidatePath(path);
    return {
      notice:
        auth.type === "header" && !updated.credential
          ? "Saved. Set its credential: a new URL or authentication removes the old one."
          : "Saved.",
    };
  } catch (error) {
    return { error: hephaestusMessage(error), values };
  }
}

/** Removes it and its credential; agent versions naming it fail their tasks until it's back. */
export async function deleteToolServerAction(
  organizationId: string,
  toolServerId: string,
): Promise<{ error?: string }> {
  const { accessToken } = await requireAdmin(
    organizationId,
    serverPath(organizationId, toolServerId),
  );
  try {
    await deleteToolServer(accessToken, organizationId, toolServerId);
  } catch (error) {
    return { error: hephaestusMessage(error) };
  }
  revalidatePath(listPath(organizationId));
  redirect(listPath(organizationId));
}

/** Stores (or replaces) its credential (`org:secret:write`); it's never shown again. */
export async function setCredentialAction(
  organizationId: string,
  toolServerId: string,
  _state: ToolServerFormState,
  form: FormData,
): Promise<ToolServerFormState> {
  const path = serverPath(organizationId, toolServerId);
  const { accessToken } = await requireAdmin(organizationId, path);
  const credential = credentialFromForm(String(form.get("credential") ?? ""));
  if ("error" in credential) return { error: credential.error };
  try {
    await setToolServerCredential(
      accessToken,
      organizationId,
      toolServerId,
      credential.value,
    );
  } catch (error) {
    return { error: hephaestusMessage(error) };
  }
  revalidatePath(path);
  return {
    notice:
      "Saved. The credential is stored securely and won't be shown again.",
  };
}

export async function deleteCredentialAction(
  organizationId: string,
  toolServerId: string,
): Promise<{ error?: string }> {
  const path = serverPath(organizationId, toolServerId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await deleteToolServerCredential(accessToken, organizationId, toolServerId);
  } catch (error) {
    return { error: hephaestusMessage(error) };
  }
  revalidatePath(path);
  return {};
}
