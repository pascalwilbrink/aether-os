import Link from "next/link";
import { Suspense } from "react";

import {
  buttonClass,
  CardGrid,
  PageHeader,
  secondaryButtonClass,
} from "@aether-os/harmonia";
import { PublishedPill } from "@/app/components/published-pill";
import { listAgents } from "@/lib/api/agora";
import { requireOrganization } from "@/lib/auth/current";

type Props = PageProps<"/orgs/[organizationId]/agents">;

/** The organization's agents (Hephaestus), each with whether new tasks can run it. */
export default function AgentsPage({ params }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Agents params={params} />
    </Suspense>
  );
}

async function Agents({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/agents`,
  );
  const agents = await listAgents(session.accessToken, organizationId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agents"
        count={agents.items.length}
        description={
          <>
            What runs tasks: instructions, a model and a runtime, in versions.
            Tasks run the published version.
          </>
        }
      >
        <Link
          href={`/orgs/${organizationId}/councils`}
          className={secondaryButtonClass}
        >
          Councils
        </Link>
        <Link
          href={`/orgs/${organizationId}/skills`}
          className={secondaryButtonClass}
        >
          Skills
        </Link>
        <Link
          href={`/orgs/${organizationId}/agents/new`}
          className={buttonClass}
        >
          New agent
        </Link>
      </PageHeader>
      <CardGrid
        empty="No agents yet."
        items={agents.items.map((agent) => ({
          key: agent.id,
          href: `/orgs/${organizationId}/agents/${agent.id}`,
          title: agent.name,
          description: agent.description,
          badge: (
            <PublishedPill
              archived={agent.status === "archived"}
              published={Boolean(agent.latestVersionId)}
            />
          ),
        }))}
      />
    </div>
  );
}
