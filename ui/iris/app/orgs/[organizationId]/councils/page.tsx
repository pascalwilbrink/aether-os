import Link from "next/link";
import { Suspense } from "react";

import { buttonClass, CardGrid, PageHeader } from "@aether-os/harmonia";
import { PublishedPill } from "@/app/components/published-pill";
import { listCouncils } from "@/lib/api/agora";
import { requireOrganization } from "@/lib/auth/current";

type Props = PageProps<"/orgs/[organizationId]/councils">;

/** The organization's councils (Agora): teams of its agents. */
export default function CouncilsPage({ params }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Councils params={params} />
    </Suspense>
  );
}

async function Councils({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/councils`,
  );
  const councils = await listCouncils(session.accessToken, organizationId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Councils"
        count={councils.items.length}
        description={
          <>
            Teams of agents: a facilitator and members who discuss, plan and
            delegate work together, with people overseeing them. Sessions with a
            council are coming next; for now, define them here.
          </>
        }
      >
        <Link
          href={`/orgs/${organizationId}/councils/new`}
          className={buttonClass}
        >
          New council
        </Link>
      </PageHeader>
      <CardGrid
        empty="No councils yet."
        items={councils.items.map((council) => ({
          key: council.id,
          href: `/orgs/${organizationId}/councils/${council.id}`,
          title: council.name,
          description: council.description,
          badge: (
            <PublishedPill
              archived={council.status === "archived"}
              published={Boolean(council.latestVersionId)}
            />
          ),
        }))}
      />
    </div>
  );
}
