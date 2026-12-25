import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { listProjects } from "@/lib/api/polis";
import { currentSession } from "@/lib/auth/current";
import { copilotAgents } from "@/lib/copilot-agents";

import { OrganizationCopilot, type CopilotProjectOption } from "./projects/[projectId]/copilot/copilot";
import { Sidebar } from "./sidebar/sidebar";

/** Every page of an organization: the sidebar (`sidebar/`) beside the page. */
export default function OrganizationLayout({
  children,
  params,
}: LayoutProps<"/orgs/[organizationId]">) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Suspense fallback={<SidebarPlaceholder />}>
        <Sidebar params={params} />
      </Suspense>
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-5xl px-4 py-8 md:px-8">{children}</div>
      </main>
      <Suspense fallback={null}>
        <OrganizationPagesCopilot params={params} />
      </Suspense>
    </div>
  );
}

/**
 * The copilot on the organization's pages outside any project
 * (docs/interaction.md): held in a project the person picks; none without
 * a project or an agent to talk to. A project's pages have their own.
 */
async function OrganizationPagesCopilot({ params }: { params: Promise<{ organizationId: string }> }) {
  const [agents, projects] = await Promise.all([copilotAgents(params), readableProjects(params)]);
  if (agents.length === 0) return null;
  return <OrganizationCopilot agents={agents} projects={projects} />;
}

/** Active projects the person can read; none when Polis doesn't answer. */
async function readableProjects(
  params: Promise<{ organizationId: string }>,
): Promise<CopilotProjectOption[]> {
  const { organizationId } = await params;
  try {
    const session = await currentSession();
    if (!session || session.organizationId !== organizationId) return [];
    const { items } = await listProjects(session.accessToken, organizationId);
    return items
      .filter((project) => project.status === "active")
      .map(({ id, name }) => ({ id, name }));
  } catch (error) {
    unstable_rethrow(error);
    return [];
  }
}

/** The sidebar's place while it loads, so the page doesn't jump. */
function SidebarPlaceholder() {
  return (
    <div className="hidden h-screen w-72 shrink-0 border-r border-zinc-200 bg-zinc-100 md:block dark:border-zinc-800/80 dark:bg-[#0f0f11]" />
  );
}
