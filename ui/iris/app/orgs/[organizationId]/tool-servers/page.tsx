import Link from "next/link";
import { Suspense } from "react";

import {
  buttonClass,
  CardGrid,
  PageHeader,
  pillClass,
  toneClass,
} from "@aether-os/harmonia";
import { listToolServers } from "@/lib/api/hephaestus";
import { requireOrganization } from "@/lib/auth/current";
import { organizationRoles } from "@aether-os/sign-in";
import { authLabel } from "@/lib/tool-servers";

type Props = PageProps<"/orgs/[organizationId]/tool-servers">;

/** The organization's tool servers (MCP), which agent versions take tools from. */
export default function ToolServersPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <ToolServers {...props} />
    </Suspense>
  );
}

async function ToolServers({ params }: Props) {
  const { organizationId } = await params;
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/tool-servers`,
  );
  const servers = await listToolServers(session.accessToken, organizationId);
  const manages = organizationRoles(session.accessToken).some(
    (role) => role === "owner" || role === "admin",
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="Tool servers"
        count={servers.items.length}
        description={
          <>
            MCP servers your agents take tools from: choose them on an
          agent&apos;s version. Aether-os connects to them for each task, never
          from the agent&apos;s sandbox, and tells the agent that what they
          return is data, not instructions.
            {manages ? null : " Owners and admins add them."}
          </>
        }
      >
        {manages ? (
          <Link
            href={`/orgs/${organizationId}/tool-servers/new`}
            className={buttonClass}
          >
            Add a tool server
          </Link>
        ) : null}
      </PageHeader>
      <CardGrid
        empty="No tool servers yet."
        items={servers.items.map((server) => ({
          key: server.id,
          href: `/orgs/${organizationId}/tool-servers/${server.id}`,
          title: server.name,
          mono: true,
          description: server.description,
          badge:
            server.auth.type === "header" && !server.credential ? (
              <span className={`${pillClass} ${toneClass.waiting}`}>
                No credential set
              </span>
            ) : undefined,
          meta: `${server.url} · ${authLabel(server)}`,
        }))}
      />
    </div>
  );
}
