import "server-only";

import { unstable_rethrow } from "next/navigation";

import type { CopilotAgentOption } from "@/app/orgs/[organizationId]/projects/[projectId]/copilot/copilot";
import { listAgents } from "@/lib/api/agora";
import { currentSession } from "@/lib/auth/current";

/** Agents the copilot can talk to: active, with a published version; none when Agora doesn't answer. */
export async function copilotAgents(
  params: Promise<{ organizationId: string }>,
): Promise<CopilotAgentOption[]> {
  const { organizationId } = await params;
  try {
    const session = await currentSession();
    if (!session || session.organizationId !== organizationId) return [];
    const { items } = await listAgents(session.accessToken, organizationId);
    return items
      .filter((agent) => agent.status === "active" && agent.latestVersionId)
      .map(({ id, name }) => ({ id, name }));
  } catch (error) {
    unstable_rethrow(error);
    return [];
  }
}
