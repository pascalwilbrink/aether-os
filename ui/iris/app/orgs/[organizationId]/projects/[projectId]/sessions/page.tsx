import Link from "next/link";
import { Suspense } from "react";

import { buttonClass, CardGrid, PageHeader, pillClass } from "@aether-os/harmonia";
import { listAgents, listCouncils } from "@/lib/api/agora";
import { listSessions } from "@/lib/api/hephaestus";
import { requireOrganization } from "@/lib/auth/current";
import { sessionStatus } from "@/lib/sessions";
import { formatTime } from "@/lib/tasks";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/sessions">;

/** The person's sessions in a project (docs/interaction.md). */
export default function SessionsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Sessions {...props} />
    </Suspense>
  );
}

async function Sessions({ params }: Props) {
  const { organizationId, projectId } = await params;
  const projectPath = `/orgs/${organizationId}/projects/${projectId}`;
  const path = `${projectPath}/sessions`;
  const session = await requireOrganization(organizationId, path);
  const token = session.accessToken;
  const [sessions, agents, councils] = await Promise.all([
    listSessions(token, organizationId, projectId),
    listAgents(token, organizationId),
    listCouncils(token, organizationId).catch(() => ({ items: [] })),
  ]);
  const names = new Map([
    ...agents.items.map((agent) => [agent.id, agent.name] as const),
    ...councils.items.map((council) => [council.id, council.name] as const),
  ]);

  return (
    <div className="space-y-10">
      <PageHeader
        title="Sessions"
        count={sessions.items.length}
        description={
          <>
            Talk to an agent, or to a council of agents, about this project. They
          can read what you can, and change nothing themselves. Only you see
          your sessions.
          </>
        }
      >
        <Link href={`${path}/new`} className={buttonClass}>
          New session
        </Link>
      </PageHeader>
      <CardGrid
        empty="You have no sessions yet."
        items={sessions.items.map((item) => {
          const status = sessionStatus(item);
          const subject = item.councilId
            ? (names.get(item.councilId) ?? "A council")
            : (names.get(item.agentId) ?? "An agent");
          return {
            key: item.id,
            href: `${path}/${item.id}`,
            title: item.title ?? `With ${subject}`,
            badge: (
              <span className={`${pillClass} ${status.classes}`}>
                {status.label}
              </span>
            ),
            description: `${item.councilId ? "Council: " : ""}${subject}`,
            meta: `Last activity ${formatTime(item.lastActivityAt)}`,
          };
        })}
      />
    </div>
  );
}
