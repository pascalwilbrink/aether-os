import { Suspense } from "react";

import { PlugIcon } from "@aether-os/design";

import { authLabel, credentialLabel, toolServerRows } from "@/lib/capabilities";
import { ApiError } from "@/lib/api/http";
import {
  getToolServer,
  listToolServerTools,
  type ToolSummary,
} from "@/lib/api/hephaestus";
import { requireAdmin } from "@/lib/auth/current";
import { tintOf } from "@/lib/lists";
import { orgPath, orNotFound, orNull } from "@/lib/pages";
import { loadPublishedAgents } from "@/lib/published-agents";

import { ActionButton } from "../../../../../components/action-button";
import {
  BackLink,
  DetailHeader,
  DetailSkeleton,
  Empty,
  Panel,
  shortDate,
} from "../../../../../components/detail";
import {
  AgentNames,
  ToneChip,
  Unavailable,
} from "../../../../../components/oversight";
import {
  deleteCredentialAction,
  deleteToolServerAction,
  setCredentialAction,
  updateToolServerAction,
} from "../../actions";
import { CredentialForm, ToolServerForm } from "../../tool-server-form";

type Props =
  PageProps<"/orgs/[organizationId]/capabilities/tool-servers/[toolServerId]">;

/**
 * One tool server (MCP, in Hephaestus): what it offers now (Hephaestus
 * connects to it), the agents whose published version uses it, its
 * credential (set, replaced, removed; never shown), its settings, and
 * removing it.
 */
export default function ToolServerPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the tool server" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId, toolServerId } = await params;
  const path = orgPath(
    organizationId,
    `/capabilities/tool-servers/${toolServerId}`,
  );
  const { accessToken: token } = await requireAdmin(organizationId, path);
  const [server, agents] = await Promise.all([
    orNotFound(getToolServer(token, organizationId, toolServerId)),
    orNull(loadPublishedAgents(token, organizationId)),
  ]);
  const [row] = toolServerRows([server], agents ?? []);
  const credential = row.credential;

  return (
    <div className="space-y-8">
      <BackLink
        href={orgPath(organizationId, "/capabilities")}
        label="Capabilities"
      />

      <DetailHeader
        Icon={PlugIcon}
        tint={tintOf(server.id)}
        name={server.name}
        status="active"
        badge={
          credential === "not-needed" ? (
            <span />
          ) : (
            <ToneChip tone={credential === "set" ? "good" : "bad"}>
              Credential {credentialLabel[credential].toLowerCase()}
            </ToneChip>
          )
        }
        description={server.description || "No description."}
        meta={[server.url, authLabel(server.auth)]}
      />

      <Panel
        title="Tools it offers"
        description={`Asked of the server now. Agents see each as ${server.name}_<tool>; an agent version takes all of them or the ones it names.`}
      >
        <Suspense fallback={<Empty>Asking the server…</Empty>}>
          <Tools
            token={token}
            organizationId={organizationId}
            serverId={server.id}
            serverName={server.name}
          />
        </Suspense>
      </Panel>

      <Panel
        title="Used by"
        description="Active agents whose published version takes this server's tools."
      >
        <div className="border-t border-zinc-200 px-6 py-4 text-sm dark:border-zinc-800">
          {agents === null ? (
            <Unavailable>
              Agora can&apos;t be reached right now, so the agents using it
              aren&apos;t shown.
            </Unavailable>
          ) : (
            <AgentNames
              agentsBase={orgPath(organizationId, "/agents")}
              agents={row.usedBy}
            />
          )}
        </div>
      </Panel>

      {server.auth.type === "header" ? (
        <Panel
          title="Credential"
          description="Kept in OpenBao and sent by Hephaestus when a task connects, never to the agent's sandbox. It's never shown again: only its last characters."
          aside={
            server.credential ? (
              <ActionButton
                action={deleteCredentialAction.bind(
                  null,
                  organizationId,
                  server.id,
                )}
                label="Remove"
                pendingLabel="Removing…"
                danger
                confirm={`Remove ${server.name}'s credential? Tasks that use it fail until there's a new one.`}
              />
            ) : null
          }
        >
          <div className="space-y-4 border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
            <p
              className={`text-sm ${credential === "missing" ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}`}
            >
              {server.credential ? (
                <>
                  Set:{" "}
                  <span className="font-mono">{server.credential.hint}</span>,
                  on {shortDate(server.credential.updatedAt)}
                </>
              ) : (
                `Not set: tasks of agents that use ${server.name} fail until it is.`
              )}
            </p>
            <CredentialForm
              action={setCredentialAction.bind(null, organizationId, server.id)}
              headerName={server.auth.headerName ?? "Authorization"}
              replacing={Boolean(server.credential)}
            />
          </div>
        </Panel>
      ) : null}

      <Panel
        title="Settings"
        description="Its name stays: agent versions name it. A new URL or authentication removes the credential."
      >
        <div className="border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
          <ToolServerForm
            action={updateToolServerAction.bind(
              null,
              organizationId,
              server.id,
            )}
            server={server}
          />
        </div>
      </Panel>

      <Panel
        title="Remove"
        description="Agent versions that use it keep naming it: their tasks fail until a tool server with this name exists again."
      >
        <div className="border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
          <ActionButton
            action={deleteToolServerAction.bind(
              null,
              organizationId,
              server.id,
            )}
            label="Remove tool server"
            pendingLabel="Removing…"
            danger
            confirm={`Remove ${server.name} and its credential?${row.usedBy.length > 0 ? ` ${row.usedBy.length} active ${row.usedBy.length === 1 ? "agent uses" : "agents use"} it.` : ""}`}
          />
        </div>
      </Panel>
    </div>
  );
}

/** Asked of the server now, so it can be slow or fail on its own. */
async function Tools({
  token,
  organizationId,
  serverId,
  serverName,
}: {
  token: string;
  organizationId: string;
  serverId: string;
  serverName: string;
}) {
  let tools: ToolSummary[];
  try {
    tools = await listToolServerTools(token, organizationId, serverId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 503) {
      return (
        <p className="border-t border-zinc-200 px-6 py-4 text-sm text-amber-700 dark:border-zinc-800 dark:text-amber-400">
          {error.message}
        </p>
      );
    }
    throw error;
  }
  if (tools.length === 0) return <Empty>It offers no tools.</Empty>;
  return (
    <ul className="divide-y divide-zinc-200 border-t border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
      {tools.map((tool) => (
        <li key={tool.name} className="px-6 py-3">
          <span className="font-mono text-zinc-900 dark:text-zinc-100">
            {serverName}_{tool.name}
          </span>
          {tool.description ? (
            <span className="mt-0.5 block text-zinc-500">
              {tool.description}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
