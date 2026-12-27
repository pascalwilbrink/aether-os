"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  archiveCouncil,
  createCouncil,
  createCouncilVersion,
  publishCouncilVersion,
} from "@/lib/api/agora";
import { messageOf } from "@/lib/api/messages";
import { requireAdmin } from "@/lib/auth/current";
import { councilVersionFromForm, KEY_PATTERN } from "@/lib/council-form";
import { textOf, valuesOf, type FormState } from "@/lib/forms";
import { orgPath } from "@/lib/pages";

/** What the version form shows after a submit: an error, or what was saved. */
export interface CouncilFormState extends FormState {
  notice?: string;
}

const councilPath = (organizationId: string, councilId: string) =>
  orgPath(organizationId, `/councils/${councilId}`);

/** Creates a council (`council:write`), then opens its Versions tab for its first version. */
export async function createCouncilAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/councils"),
  );
  const values = valuesOf(form);
  const name = textOf(form, "name");
  const key = textOf(form, "key");
  if (!name) return { error: "Give the council a name.", values };
  if (!KEY_PATTERN.test(key)) {
    return {
      error:
        "The key is lowercase letters, digits and hyphens, starting with a letter (e.g. software-architecture).",
      values,
    };
  }
  let councilId: string;
  try {
    councilId = (
      await createCouncil(accessToken, organizationId, {
        key,
        name,
        description: textOf(form, "description"),
      })
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  revalidatePath(orgPath(organizationId, "/councils"));
  redirect(`${councilPath(organizationId, councilId)}?tab=versions`);
}

/**
 * A new version of a council (versions never change; Agora checks its
 * agents), published at once when asked (`council:publish`).
 */
export async function createCouncilVersionAction(
  organizationId: string,
  councilId: string,
  _state: CouncilFormState,
  form: FormData,
): Promise<CouncilFormState> {
  const path = councilPath(organizationId, councilId);
  const { accessToken } = await requireAdmin(
    organizationId,
    `${path}?tab=versions`,
  );
  const values = valuesOf(form);
  const parsed = councilVersionFromForm(values.text);
  if ("error" in parsed) return { error: parsed.error, values };
  const publish = values.text.publish === "on";
  let created;
  try {
    created = await createCouncilVersion(
      accessToken,
      organizationId,
      councilId,
      parsed.request,
    );
  } catch (error) {
    return { error: messageOf(error), values };
  }
  if (publish) {
    try {
      await publishCouncilVersion(
        accessToken,
        organizationId,
        councilId,
        created.id,
      );
    } catch (error) {
      revalidatePath(path);
      return {
        error: `Version ${created.version} was saved as a draft, but not published: ${messageOf(error)}`,
      };
    }
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/councils"));
  return {
    notice: publish
      ? `Version ${created.version} is published: new sessions use it.`
      : `Version ${created.version} saved as a draft.`,
  };
}

/** Publishes a draft (`council:publish`); the published one before it is deprecated. */
export async function publishCouncilVersionAction(
  organizationId: string,
  councilId: string,
  versionId: string,
): Promise<FormState> {
  const path = councilPath(organizationId, councilId);
  const { accessToken } = await requireAdmin(
    organizationId,
    `${path}?tab=versions`,
  );
  try {
    await publishCouncilVersion(
      accessToken,
      organizationId,
      councilId,
      versionId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/councils"));
  return {};
}

/** Archives the council (`council:write`): no new versions or sessions. */
export async function archiveCouncilAction(
  organizationId: string,
  councilId: string,
): Promise<FormState> {
  const path = councilPath(organizationId, councilId);
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    await archiveCouncil(accessToken, organizationId, councilId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  revalidatePath(path);
  revalidatePath(orgPath(organizationId, "/councils"));
  return {};
}
