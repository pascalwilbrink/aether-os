import "server-only";

import { unstable_rethrow } from "next/navigation";

import { listModels } from "@/lib/api/pylon";
import type { ModelChoice } from "@/lib/kits";
import { modelValue } from "@/lib/kits";
import { providerLabel } from "@/lib/models";

/**
 * Pylon's active chat models, for a kit's model field; null when Pylon
 * doesn't answer (the field is then typed as provider/model).
 */
export async function kitModelChoices(
  token: string,
): Promise<ModelChoice[] | null> {
  try {
    return (await listModels(token))
      .filter((model) => model.status === "active" && model.kind === "chat")
      .map((model) => ({
        value: modelValue(model.provider, model.model),
        label: model.name,
        provider: providerLabel(model.provider),
      }));
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}
