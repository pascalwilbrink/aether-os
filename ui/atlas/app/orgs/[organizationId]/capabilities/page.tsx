import Link from "next/link";
import { Suspense } from "react";

import { AgentIcon, PlugIcon, PuzzleIcon, AlertIcon } from "@aether-os/design";

import { listSkills } from "@/lib/api/agora";
import { listToolServers } from "@/lib/api/hephaestus";
import { requireAdmin } from "@/lib/auth/current";
import {
  capabilityAttention,
  capabilityTotals,
  credentialLabel,
  missingToolServers,
  skillRows,
  toolServerRows,
  type CredentialState,
} from "@/lib/capabilities";
import { config } from "@/lib/config";
import { orgPath, orNull } from "@/lib/pages";
import { loadPublishedAgents } from "@/lib/published-agents";

import { CreateDialog } from "../../../components/create-dialog";
import {
  DetailSkeleton,
  Empty,
  Panel,
  StatTiles,
} from "../../../components/detail";
import {
  AgentNames,
  Attention,
  Cell,
  IrisLink,
  OutLink,
  PageTop,
  Table,
  ToneChip,
  Unavailable,
  type Tone,
} from "../../../components/oversight";
import { createToolServerAction } from "./actions";
import { ToolServerForm } from "./tool-server-form";

type Props = PageProps<"/orgs/[organizationId]/capabilities">;

/**
 * What the organization's agents can use: its tool servers (MCP, in
 * Hephaestus) and skills (Agora), each with the agents whose published
 * version takes it, and what needs attention. Tool servers are added here
 * and managed on their own pages; skills are written in Iris.
 */
export default function CapabilitiesPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the capabilities" />}>
      <Content params={params} />
    </Suspense>
  );
}

const CREDENTIAL_TONE: Record<CredentialState, Tone> = {
  "not-needed": "muted",
  set: "good",
  missing: "bad",
};

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/capabilities"),
  );
  const [servers, skills, agents] = await Promise.all([
    orNull(listToolServers(token, organizationId)),
    orNull(listSkills(token, organizationId)),
    orNull(loadPublishedAgents(token, organizationId)),
  ]);
  const serverRows = toolServerRows(servers ?? [], agents ?? []);
  const missing = servers ? missingToolServers(servers, agents ?? []) : [];
  const skillList = skillRows(skills ?? [], agents ?? []);
  const totals = capabilityTotals(serverRows, skillList);
  const iris = `${config.irisUrl}/orgs/${organizationId}`;
  const agentsBase = orgPath(organizationId, "/agents");

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="AI workforce"
        title="Capabilities"
        description="The tools and skills the organization's agents work with: tool servers (MCP) they call during a run, and skills that teach them how to do the work. Which agents use each comes from their published versions. Tool servers are added and managed here; skills are written in Iris."
      />

      <p className="text-sm text-zinc-500">
        Skills can also come from the agents&apos; own work:{" "}
        <Link
          href={orgPath(organizationId, "/capabilities/skill-evolution")}
          className="font-medium text-zinc-900 hover:underline dark:text-zinc-100"
        >
          Skill evolution
        </Link>{" "}
        has the curator&apos;s settings, the candidates waiting and its
        extractions.
      </p>

      <StatTiles
        stats={[
          {
            label: "Tool servers",
            value: String(totals.toolServers),
            Icon: PlugIcon,
          },
          {
            label: "Active skills",
            value: String(totals.skills),
            Icon: PuzzleIcon,
          },
          {
            label: "Agents using tools",
            value: String(totals.agentsWithTools),
            title:
              "Active agents whose published version takes a tool server's tools",
            Icon: AgentIcon,
          },
          {
            label: "Skill pins behind",
            value: String(totals.behind),
            title: "Agents pinning an older version of a skill than its latest",
            Icon: AlertIcon,
          },
        ]}
      />

      <Attention items={capabilityAttention(serverRows, missing, skillList)} />
      {agents === null ? (
        <Unavailable>
          Agora can&apos;t be reached right now, so which agents use each tool
          server and skill isn&apos;t shown.
        </Unavailable>
      ) : null}

      <Panel
        title={`Tool servers (${serverRows.length})`}
        description="MCP servers that agents' tools come from, connected from Hephaestus for each run, never from the sandbox. A server that signs in with a credential needs one set before its tools work."
        aside={
          <CreateDialog
            label="Add tool server"
            title="New tool server"
            description="An MCP server (Streamable HTTP) whose tools agents can take: choose them on an agent's version. Hephaestus connects to it for each task and tells the agent that what it returns is data, not instructions."
          >
            <ToolServerForm
              action={createToolServerAction.bind(null, organizationId)}
            />
          </CreateDialog>
        }
      >
        {servers === null ? (
          <Empty>
            Hephaestus can&apos;t be reached right now, so the tool servers
            aren&apos;t shown.
          </Empty>
        ) : serverRows.length === 0 ? (
          <Empty>No tool servers yet. Add one to give agents tools.</Empty>
        ) : (
          <Table
            headings={["Server", "Signs in with", "Credential", "Used by"]}
          >
            {serverRows.map((server) => (
              <tr key={server.id}>
                <Cell>
                  <Link
                    href={orgPath(
                      organizationId,
                      `/capabilities/tool-servers/${server.id}`,
                    )}
                    className="font-medium text-zinc-900 hover:underline dark:text-zinc-100"
                  >
                    {server.name}
                  </Link>
                  <span
                    className="block max-w-sm truncate text-xs text-zinc-500"
                    title={server.url}
                  >
                    {server.url}
                  </span>
                  {server.description ? (
                    <span className="mt-1 block max-w-sm text-xs text-zinc-500">
                      {server.description}
                    </span>
                  ) : null}
                </Cell>
                <Cell muted>{server.auth}</Cell>
                <Cell>
                  <ToneChip tone={CREDENTIAL_TONE[server.credential]}>
                    {credentialLabel[server.credential]}
                  </ToneChip>
                  {server.hint ? (
                    <span className="ml-2 font-mono text-xs text-zinc-500">
                      {server.hint}
                    </span>
                  ) : null}
                </Cell>
                <Cell>
                  <AgentNames
                    agentsBase={agentsBase}
                    agents={server.usedBy}
                    note={(i) => {
                      const tools = server.usedBy[i].tools;
                      return tools ? (
                        <span
                          className="text-xs text-zinc-500"
                          title={tools.join(", ")}
                        >
                          {" "}
                          ({tools.length}{" "}
                          {tools.length === 1 ? "tool" : "tools"})
                        </span>
                      ) : null;
                    }}
                  />
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel
        title={`Skills (${skillList.length})`}
        description="Agent Skills folders in versions: an agent version pins the version it uses, so a new version reaches an agent only with its next version."
        aside={<IrisLink href={`${iris}/skills`}>Manage in Iris</IrisLink>}
      >
        {skills === null ? (
          <Empty>
            Agora can&apos;t be reached right now, so the skills aren&apos;t
            shown.
          </Empty>
        ) : skillList.length === 0 ? (
          <Empty>No skills yet. Write or upload one in Iris.</Empty>
        ) : (
          <Table headings={["Skill", "Latest", "Status", "Pinned by"]}>
            {skillList.map((skill) => (
              <tr key={skill.id}>
                <Cell>
                  <OutLink href={`${iris}/skills/${skill.id}`}>
                    {skill.name}
                  </OutLink>
                  {skill.description ? (
                    <span className="mt-1 block max-w-md text-xs text-zinc-500">
                      {skill.description}
                    </span>
                  ) : null}
                </Cell>
                <Cell muted>Version {skill.latestVersion}</Cell>
                <Cell>
                  <ToneChip tone={skill.status === "active" ? "good" : "muted"}>
                    {skill.status === "active" ? "Active" : "Archived"}
                  </ToneChip>
                </Cell>
                <Cell>
                  <AgentNames
                    agentsBase={agentsBase}
                    agents={skill.usedBy}
                    note={(i) => {
                      const use = skill.usedBy[i];
                      return (
                        <span
                          className={`text-xs ${use.behind ? "text-amber-600 dark:text-amber-400" : "text-zinc-500"}`}
                          title={
                            use.behind
                              ? `The latest is version ${skill.latestVersion}`
                              : undefined
                          }
                        >
                          {" "}
                          (v{use.version}
                          {use.behind ? ", behind" : ""})
                        </span>
                      );
                    }}
                  />
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
