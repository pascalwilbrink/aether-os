"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { setSkillEvolutionSettings } from "@/lib/api/agora";
import { messageOf } from "@/lib/api/messages";
import { requireAdmin } from "@/lib/auth/current";
import { textOf, valuesOf, type FormState } from "@/lib/forms";
import { orgPath } from "@/lib/pages";
import { settingsFromForm } from "@/lib/skill-evolution";

// A Server Function checks the person itself: it's its own endpoint.
// Agora lets owners and admins change the settings (`org:manage`).

/** Saves skill evolution's settings. */
export async function saveSkillEvolutionAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const path = orgPath(organizationId, "/capabilities/skill-evolution");
  const { accessToken } = await requireAdmin(organizationId, path);
  const parsed = settingsFromForm((name) => textOf(form, name));
  if ("error" in parsed) return { error: parsed.error, values: valuesOf(form) };
  try {
    await setSkillEvolutionSettings(
      accessToken,
      organizationId,
      parsed.request,
    );
  } catch (error) {
    unstable_rethrow(error);
    return { error: messageOf(error), values: valuesOf(form) };
  }
  revalidatePath(path);
  return { saved: true };
}
