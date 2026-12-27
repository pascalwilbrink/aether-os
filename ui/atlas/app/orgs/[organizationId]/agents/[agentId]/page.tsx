import { Suspense, type ReactNode } from "react";

import {
  AgentIcon,
  ArrowUpRightIcon,
  BranchIcon,
  HierarchyIcon,
  PulseIcon,
  PuzzleIcon,
} from "@aether-os/design";

import { loadAccess } from "@/lib/access";
import { draftFromVersion, VOCABULARY_LABELS } from "@/lib/agent-draft";
import {
  AGENT_TABS,
  agentActivity,
  versionChanges,
  type Publication,
} from "@/lib/agents";
import {
  getAgent,
  listAgentVersions,
  type AgentVersion,
} from "@/lib/api/agora";
import { getOrganization } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { timeAgo } from "@/lib/dashboard";
import { plural, tabFrom, tintOf } from "@/lib/lists";
import { orgPath, orNotFound } from "@/lib/pages";

import {
  BackLink,
  Badge,
  DetailHeader,
  DetailSkeleton,
  Empty,
  Facts,
  Panel,
  PanelLink,
  shortDate,
  StatTiles,
  StatusBadge,
  Tabs,
} from "../../../../components/detail";
import { ActionButton } from "../../../../components/action-button";
import { EventList } from "../../../../components/event-list";
import { PublicationBadge } from "../../../../components/publication-badge";
import {
  archiveAgentAction,
  publishVersionAction,
  saveAgentAction,
} from "../actions";
import { factoryOptions } from "../factory-options";
import { AgentMenu } from "./agent-menu";
import { Organization } from "./organization";

type Props = PageProps<"/orgs/[organizationId]/agents/[agentId]">;

const VERSION_STATUS: Record<AgentVersion["status"], string> = {
  published:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  draft:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  deprecated:
    "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
};

/**
 * An agent (Agora): its published version's configuration, capabilities,
 * tools and skills, where it sits in the organization (Polis), its versions
 * and what happened to it, in tabs (`?tab=`). It's written, published and archived in Iris ("Edit
 * configuration").
 */
export default function AgentPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the agent" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, agentId } = await params;
  const tab = tabFrom(AGENT_TABS, (await searchParams).tab);
  const base = orgPath(organizationId, `/agents/${agentId}`);
  const session = await requireAdmin(organizationId, base);
  const token = session.accessToken;
  const agent = await orNotFound(getAgent(token, organizationId, agentId));
  const active = agent.status === "active";
  const [versions, organization, access, options] = await Promise.all([
    listAgentVersions(token, organizationId, agentId),
    getOrganization(token, organizationId),
    loadAccess(session, organizationId),
    // The new-version wizard's choices, only while the agent takes versions.
    active ? factoryOptions(token, organizationId) : null,
  ]);

  const memberName = new Map(access.members.map((m) => [m.userId, m.name]));
  const nameOf = (sub: string) => memberName.get(sub) ?? "Someone";
  const published =
    versions.find((v) => v.id === agent.latestVersionId) ?? null;
  const drafts = versions.filter((v) => v.status === "draft");
  const publication: Publication = published
    ? "published"
    : drafts.length > 0
      ? "draft"
      : "none";
  // The version to describe: the published one, else the newest draft.
  const shown =
    published ?? [...versions].sort((a, b) => b.version - a.version)[0] ?? null;
  const events = agentActivity(agent, versions, nameOf);
  const now = new Date();
  const irisAgent = `${config.irisUrl}/orgs/${organizationId}/agents/${agentId}`;
  const byNumber = [...versions].sort((a, b) => a.version - b.version);
  const nextNumber = (byNumber.at(-1)?.version ?? 0) + 1;

  const stats = [
    { label: "Definition owner", value: "Agora", Icon: AgentIcon },
    { label: "Runtime owner", value: "Hephaestus", Icon: PulseIcon },
    { label: "Organization", value: organization.name, Icon: HierarchyIcon },
    {
      label: "Model",
      value: shown ? shown.model.model : "—",
      title: shown ? shown.model.provider : undefined,
      Icon: PuzzleIcon,
    },
  ];

  return (
    <div className="space-y-8">
      <BackLink href={orgPath(organizationId, "/agents")} label="Agents" />

      <DetailHeader
        Icon={AgentIcon}
        tint={tintOf(agent.id)}
        name={agent.name}
        status={agent.status}
        badge={
          <>
            <StatusBadge status={agent.status} />
            <PublicationBadge publication={publication} />
          </>
        }
        description={agent.description}
        meta={[
          published
            ? `v${published.version}`
            : plural(drafts.length, "draft", "drafts"),
          shown ? shown.model.model : null,
          `Updated ${timeAgo(events[0]?.at ?? agent.updatedAt, now)}`,
        ].filter((fact): fact is string => fact !== null)}
        action={
          options ? (
            <AgentMenu
              name={agent.name}
              base={orgPath(organizationId, "/agents")}
              irisAgent={irisAgent}
              versionAction={saveAgentAction.bind(
                null,
                organizationId,
                agentId,
              )}
              archiveAction={archiveAgentAction.bind(
                null,
                organizationId,
                agentId,
              )}
              options={options}
              next={{
                number: nextNumber,
                // A draft stays one unless the person chooses to publish it.
                initial: {
                  ...draftFromVersion(agent, shown),
                  publish: shown?.status !== "draft",
                },
              }}
            />
          ) : null
        }
      />

      <StatTiles stats={stats} />

      <Tabs
        label="Agent sections"
        tabs={AGENT_TABS}
        current={tab}
        base={base}
      />

      {tab === "configuration" ? (
        <Configuration
          version={shown}
          isPublished={shown !== null && shown === published}
        />
      ) : tab === "capabilities" ? (
        <Capabilities version={shown} irisAgent={irisAgent} />
      ) : tab === "organization" ? (
        <Organization
          token={token}
          organizationId={organizationId}
          agentId={agentId}
          editable={active}
        />
      ) : tab === "versions" ? (
        <Panel
          title="Versions"
          description="Every version, newest first. One is published (live) at a time; versions never change."
        >
          {versions.length === 0 ? (
            <Empty>No versions yet. Write one with Edit configuration.</Empty>
          ) : (
            <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {[...byNumber].reverse().map((version) => {
                const previous =
                  byNumber[byNumber.indexOf(version) - 1] ?? null;
                return (
                  <li
                    key={version.id}
                    className="flex flex-wrap items-center gap-4 px-6 py-4"
                  >
                    <span
                      className={`flex size-10 shrink-0 items-center justify-center rounded-full ${
                        version.status === "published"
                          ? "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"
                          : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                      }`}
                    >
                      <BranchIcon width={18} height={18} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2.5">
                        <span className="font-mono text-zinc-900 dark:text-zinc-100">
                          v{version.version}
                        </span>
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${VERSION_STATUS[version.status]}`}
                        >
                          {version.status === "published"
                            ? "Live"
                            : version.status}
                        </span>
                      </span>
                      <span className="mt-1 block truncate text-sm text-zinc-500">
                        {versionChanges(previous, version)} ·{" "}
                        {version.model.model} · by {nameOf(version.createdBy)}
                      </span>
                    </span>
                    {version.status === "draft" && active ? (
                      <ActionButton
                        action={publishVersionAction.bind(
                          null,
                          organizationId,
                          agentId,
                          version.id,
                        )}
                        label="Publish"
                        pendingLabel="Publishing…"
                        confirm={
                          published
                            ? `Publish version ${version.version}? Version ${published.version} is deprecated: tasks already running keep it.`
                            : undefined
                        }
                      />
                    ) : null}
                    <span
                      className="w-28 shrink-0 text-right text-sm text-zinc-500"
                      title={
                        version.publishedAt
                          ? `Written ${shortDate(version.createdAt)}`
                          : undefined
                      }
                    >
                      {shortDate(version.publishedAt ?? version.createdAt)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      ) : tab === "activity" ? (
        <Panel
          title="Activity"
          description="What happened to this agent in Agora."
        >
          <EventList events={events} now={now} />
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="space-y-6 lg:col-span-3">
            <Panel title="Purpose & responsibilities">
              <div className="px-6 pb-6">
                <p className="text-zinc-500">
                  {agent.description || (
                    <span className="italic">No description</span>
                  )}
                </p>
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <Fact label="Created by" value={nameOf(agent.createdBy)} />
                  <Fact label="Created" value={shortDate(agent.createdAt)} />
                  <Fact
                    label="Execution"
                    value={
                      shown
                        ? `${shown.runtime.executionMode === "coding" ? "Coding" : "Standard"}${
                            shown.runtime.sandboxRequired
                              ? ", in a sandbox"
                              : ""
                          }`
                        : "—"
                    }
                  />
                  <Fact
                    label="Versions"
                    value={`${versions.length}${drafts.length > 0 ? ` (${plural(drafts.length, "draft", "drafts")})` : ""}`}
                  />
                </div>
              </div>
            </Panel>
            <Panel
              title="Capabilities"
              aside={
                <PanelLink href={`${base}?tab=capabilities`}>
                  View all
                </PanelLink>
              }
            >
              <div className="px-6 pb-6">
                <Chips
                  items={
                    shown
                      ? [...shown.capabilities, ...enabledNames(shown.tools)]
                      : []
                  }
                  empty="No capabilities or tools yet."
                />
                <p className="mt-4 text-xs text-zinc-500">
                  Capabilities are what the agent declares; tools come from the
                  organization&apos;s tool servers, configured per version.
                </p>
              </div>
            </Panel>
          </div>
          <div className="space-y-6 lg:col-span-2">
            <Panel title="Runtime status">
              <div className="px-6 pb-6">
                <div className="flex items-center gap-4 rounded-xl border border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <PulseIcon width={18} height={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-zinc-900 dark:text-zinc-100">
                      {published
                        ? "Runs in tasks and sessions"
                        : "Can't run yet"}
                    </span>
                    <span className="block text-sm text-zinc-500">
                      Hephaestus runtime
                    </span>
                  </span>
                  <PublicationBadge publication={publication} />
                </div>
                <div className="mt-4">
                  <Facts
                    facts={[
                      [
                        "Published version",
                        published ? `v${published.version}` : "None",
                      ],
                      [
                        "Published",
                        published?.publishedAt
                          ? timeAgo(published.publishedAt, now)
                          : "—",
                      ],
                      [
                        "Network",
                        shown ? (shown.runtime.networkAccess ?? "none") : "—",
                      ],
                    ]}
                  />
                </div>
              </div>
            </Panel>
            <Panel
              title="Recent activity"
              aside={
                <PanelLink href={`${base}?tab=activity`}>View all</PanelLink>
              }
            >
              <EventList events={events.slice(0, 3)} now={now} />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

const enabledNames = (entries: { name: string; enabled: boolean }[]) =>
  entries.filter((entry) => entry.enabled).map((entry) => entry.name);

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-zinc-200 px-4 py-3 dark:border-zinc-800">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-zinc-900 dark:text-zinc-100">{value}</p>
    </div>
  );
}

function Chips({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0)
    return <p className="text-sm text-zinc-500">{empty}</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {[...new Set(items)].map((item) => (
        <span
          key={item}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-200"
        >
          <PuzzleIcon width={14} height={14} className="text-violet-500" />
          {item}
        </span>
      ))}
    </div>
  );
}

/** The shown version's model, runtime and instructions. */
function Configuration({
  version,
  isPublished,
}: {
  version: AgentVersion | null;
  isPublished: boolean;
}) {
  if (version === null) {
    return (
      <Panel title="Configuration">
        <Empty>No versions yet. Write one in Iris.</Empty>
      </Panel>
    );
  }
  const { model, runtime } = version;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel
        title={`Version ${version.version}`}
        description={
          isPublished
            ? "The published version."
            : "The newest draft: none is published."
        }
      >
        <div className="px-6 pb-6">
          <Facts
            facts={[
              ["Provider", model.provider],
              [
                "Model",
                <span key="m" className="font-mono">
                  {model.model}
                </span>,
              ],
              ["Temperature", model.temperature ?? "Default"],
              ["Max tokens", model.maxTokens ?? "Default"],
              ["Runtime", runtime.provider],
              [
                "Execution mode",
                runtime.executionMode === "coding" ? "Coding" : "Standard",
              ],
              ["Sandbox", runtime.sandboxRequired ? "Required" : "Not needed"],
              ...(runtime.sandboxRequired
                ? ([
                    [
                      "Sandbox image",
                      runtime.sandboxImage ? (
                        <span key="i" className="font-mono text-xs break-all">
                          {runtime.sandboxImage}
                        </span>
                      ) : (
                        "Default"
                      ),
                    ],
                    [
                      "Sandbox memory",
                      runtime.sandboxMemoryMb
                        ? `${runtime.sandboxMemoryMb} MiB`
                        : "Default",
                    ],
                    [
                      "Sandbox workspace",
                      runtime.sandboxWorkspaceMb
                        ? `${runtime.sandboxWorkspaceMb} MiB`
                        : "Default",
                    ],
                  ] as [string, ReactNode][])
                : []),
              ["Steps per task", runtime.maxSteps ?? "20 (default)"],
              [
                "Vocabulary",
                VOCABULARY_LABELS[runtime.vocabulary ?? "tools"].title,
              ],
              ["Network", runtime.networkAccess ?? "none"],
              [
                "Allowed hosts",
                runtime.allowedHosts && runtime.allowedHosts.length > 0
                  ? runtime.allowedHosts.join(", ")
                  : "—",
              ],
            ]}
          />
        </div>
      </Panel>
      <Panel
        title="Instructions"
        description="What the agent is told before every run."
      >
        <pre className="mx-6 mb-6 max-h-[32rem] overflow-auto rounded-xl border border-zinc-200 bg-zinc-50 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-700 dark:border-zinc-800 dark:bg-black/30 dark:text-zinc-300">
          {version.instructions}
        </pre>
      </Panel>
    </div>
  );
}

/** The shown version's capabilities, tool servers (and which tools) and skills. */
function Capabilities({
  version,
  irisAgent,
}: {
  version: AgentVersion | null;
  irisAgent: string;
}) {
  const manage = (
    <a
      href={irisAgent}
      className="inline-flex shrink-0 items-center gap-1.5 text-sm text-violet-600 hover:text-violet-500 dark:text-violet-400"
    >
      Manage in Iris
      <ArrowUpRightIcon width={14} height={14} />
    </a>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Panel
        title="Capabilities"
        description="What the agent declares it can do."
        aside={manage}
      >
        <div className="px-6 pb-6">
          <Chips items={version?.capabilities ?? []} empty="None declared." />
        </div>
      </Panel>
      <Panel
        title="Tool servers"
        description="MCP servers of the organization, and which tools."
      >
        {version === null || version.tools.length === 0 ? (
          <Empty>No tool servers.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {version.tools.map((tool) => (
              <li
                key={tool.name}
                className="flex items-center justify-between gap-4 px-6 py-3"
              >
                <span className="min-w-0">
                  <span className="block font-mono text-sm text-zinc-900 dark:text-zinc-100">
                    {tool.name}
                  </span>
                  <span className="block truncate text-xs text-zinc-500">
                    {tool.tools && tool.tools.length > 0
                      ? tool.tools.join(", ")
                      : "All its tools"}
                  </span>
                </span>
                {tool.enabled ? null : <Badge>Off</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel
        title="Skills"
        description="Pinned versions of the organization's skills."
      >
        {version === null || version.skills.length === 0 ? (
          <Empty>No skills.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {version.skills.map((skill) => (
              <li
                key={skill.name}
                className="flex items-center justify-between gap-4 px-6 py-3"
              >
                <span className="font-mono text-sm text-zinc-900 dark:text-zinc-100">
                  {skill.name}
                </span>
                <span className="flex items-center gap-2 text-xs text-zinc-500">
                  v{skill.version}
                  {skill.enabled ? null : <Badge>Off</Badge>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
