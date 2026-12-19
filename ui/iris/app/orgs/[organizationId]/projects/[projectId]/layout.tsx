import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { listAgents } from "@/lib/api/agora";
import { getProject } from "@/lib/api/polis";
import { currentSession } from "@/lib/auth/current";

import { Copilot, type CopilotAgentOption } from "./copilot/copilot";
import { ProjectTabs } from "./project-tabs";

/** Every project page: the project's name and tabs, the page, and the copilot beside it (`copilot/`). */
export default function ProjectLayout({
  children,
  params,
}: LayoutProps<"/orgs/[organizationId]/projects/[projectId]">) {
  return (
    <>
      <Suspense fallback={<div className="mb-8 h-[4.75rem]" />}>
        <ProjectHeader params={params} />
      </Suspense>
      {children}
      <Suspense fallback={null}>
        <ProjectCopilot params={params} />
      </Suspense>
    </>
  );
}

/** The project's name and its tabs; only the tabs when it can't be read (the page says why). */
async function ProjectHeader({
  params,
}: {
  params: Promise<{ organizationId: string; projectId: string }>;
}) {
  const { organizationId, projectId } = await params;
  return (
    <div className="mb-8 space-y-3">
      <p className="h-7 truncate text-lg font-semibold">
        {await projectName(organizationId, projectId)}
      </p>
      <ProjectTabs projectPath={`/orgs/${organizationId}/projects/${projectId}`} />
    </div>
  );
}

async function projectName(
  organizationId: string,
  projectId: string,
): Promise<string | null> {
  try {
    const session = await currentSession();
    if (!session || session.organizationId !== organizationId) return null;
    return (await getProject(session.accessToken, organizationId, projectId)).name;
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/** The copilot, once the agents it can talk to are known. */
async function ProjectCopilot({ params }: { params: Promise<{ organizationId: string }> }) {
  return <Copilot agents={await copilotAgents(params)} />;
}

/** Agents the copilot can talk to: active, with a published version; none when Agora doesn't answer. */
async function copilotAgents(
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
