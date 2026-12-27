import "server-only";

import { unstable_rethrow } from "next/navigation";

import { listActiveSkills } from "@/lib/api/agora";
import { listToolServers } from "@/lib/api/hephaestus";
import { listModels } from "@/lib/api/pylon";
import { providerLabel } from "@/lib/models";

import type { FactoryOptions } from "./agent-factory";

/** A call's value, or null when its service doesn't answer (the wizard says so). */
async function optional<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/** What the wizard offers: Pylon's available chat models, the tool servers and active skills. */
export async function factoryOptions(
  token: string,
  organizationId: string,
): Promise<FactoryOptions> {
  const [models, toolServers, skills] = await Promise.all([
    optional(listModels(token)),
    optional(listToolServers(token, organizationId)),
    optional(listActiveSkills(token, organizationId)),
  ]);
  return {
    models:
      models
        ?.filter((model) => model.status === "active" && model.kind === "chat")
        .map((model) => ({
          value: `${model.provider}/${model.model}`,
          label: model.name,
          provider: providerLabel(model.provider),
        })) ?? null,
    toolServers:
      toolServers?.map((server) => ({
        name: server.name,
        description: server.description,
      })) ?? null,
    skills:
      skills?.map((skill) => ({
        name: skill.name,
        description: skill.description,
        version: String(skill.latestVersion),
      })) ?? null,
  };
}
