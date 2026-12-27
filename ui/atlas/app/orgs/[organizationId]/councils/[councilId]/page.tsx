import Link from "next/link";
import { Suspense } from "react";

import {
  AgentIcon,
  ArrowUpRightIcon,
  BranchIcon,
  ChevronRightIcon,
  CouncilIcon,
  IdBadgeIcon,
  ShieldCheckIcon,
  TargetIcon,
} from "@aether-os/design";

import { loadAccess } from "@/lib/access";
import { agentActivity, type Publication } from "@/lib/agents";
import {
  getCouncil,
  listAgents,
  listCouncilVersions,
  type CouncilVersion,
} from "@/lib/api/agora";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { fieldsFromVersion } from "@/lib/council-form";
import {
  COUNCIL_TABS,
  MODE_LABEL,
  PARTICIPATION_LABEL,
  participants,
  type Participant,
} from "@/lib/councils";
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
  RowIcon,
  RowText,
  shortDate,
  StatTiles,
  StatusBadge,
  Tabs,
} from "../../../../components/detail";
import { ActionButton } from "../../../../components/action-button";
import { EventList } from "../../../../components/event-list";
import { PublicationBadge } from "../../../../components/publication-badge";
import {
  archiveCouncilAction,
  createCouncilVersionAction,
  publishCouncilVersionAction,
} from "../actions";
import { CouncilVersionForm } from "../council-forms";

type Props = PageProps<"/orgs/[organizationId]/councils/[councilId]">;

const VERSION_STATUS: Record<CouncilVersion["status"], string> = {
  published:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  draft:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  deprecated:
    "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
};

/**
 * A council (Agora): its charter and how it works, its facilitator and
 * members, its versions and what happened to it, in tabs (`?tab=`), from its
 * published version (else the newest draft). The Versions tab lists every
 * version (a draft published there) and writes the next one, prefilled from
 * the latest; the header archives it. Sessions with it start in Iris.
 */
export default function CouncilPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the council" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, councilId } = await params;
  const tab = tabFrom(COUNCIL_TABS, (await searchParams).tab);
  const base = orgPath(organizationId, `/councils/${councilId}`);
  const session = await requireAdmin(organizationId, base);
  const token = session.accessToken;
  const council = await orNotFound(
    getCouncil(token, organizationId, councilId),
  );
  const [versions, agents, access] = await Promise.all([
    listCouncilVersions(token, organizationId, councilId),
    listAgents(token, organizationId),
    loadAccess(session, organizationId),
  ]);

  const memberName = new Map(access.members.map((m) => [m.userId, m.name]));
  const nameOf = (sub: string) => memberName.get(sub) ?? "Someone";
  const published =
    versions.find((v) => v.id === council.latestVersionId) ?? null;
  const drafts = versions.filter((v) => v.status === "draft");
  const publication: Publication = published
    ? "published"
    : drafts.length > 0
      ? "draft"
      : "none";
  const shown =
    published ?? [...drafts].sort((a, b) => b.version - a.version)[0] ?? null;
  const people = shown ? participants(shown, agents) : [];
  const facilitator = people.find((p) => p.facilitator) ?? null;
  const members = people.filter((p) => !p.facilitator);
  const events = agentActivity(council, versions, nameOf, "Council");
  const now = new Date();
  const irisCouncil = `${config.irisUrl}/orgs/${organizationId}/councils/${councilId}`;
  const active = council.status === "active";
  const byNumber = [...versions].sort((a, b) => b.version - a.version);
  const latest = byNumber[0];
  // Agora takes agents that are active and have a published version.
  const choosable = agents
    .filter((agent) => agent.status === "active" && agent.latestVersionId)
    .map((agent) => ({ id: agent.id, name: agent.name }));
  const agentName = new Map(agents.map((agent) => [agent.id, agent.name]));

  const stats = [
    {
      label: "Status",
      value: council.status === "active" ? "Active" : "Archived",
      Icon: TargetIcon,
    },
    { label: "AI members", value: String(members.length), Icon: AgentIcon },
    {
      label: "Facilitator",
      value: facilitator?.name ?? "—",
      Icon: IdBadgeIcon,
    },
    {
      label: "Version",
      value: shown ? `v${shown.version}${published ? "" : " (draft)"}` : "None",
      Icon: ShieldCheckIcon,
    },
  ];

  return (
    <div className="space-y-8">
      <BackLink href={orgPath(organizationId, "/councils")} label="Councils" />

      <DetailHeader
        Icon={CouncilIcon}
        tint={tintOf(council.id)}
        name={council.name}
        status={council.status}
        badge={
          <>
            <StatusBadge status={council.status} />
            {publication === "published" ? null : (
              <PublicationBadge publication={publication} />
            )}
          </>
        }
        description={council.description}
        meta={[
          council.key,
          facilitator ? `Facilitated by ${facilitator.name}` : null,
          "Governed by Agora",
        ].filter((fact): fact is string => fact !== null)}
        action={
          <div className="flex flex-wrap items-start gap-3">
            {active ? (
              <ActionButton
                action={archiveCouncilAction.bind(
                  null,
                  organizationId,
                  councilId,
                )}
                label="Archive council"
                pendingLabel="Archiving…"
                confirm={`Archive ${council.name}? It takes no new versions or sessions, and it can't be undone.`}
                danger
              />
            ) : null}
            <a
              href={irisCouncil}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-5 py-3 font-medium text-zinc-900 hover:border-zinc-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-100 dark:hover:border-zinc-500"
            >
              Sessions in Iris
              <ArrowUpRightIcon width={16} height={16} />
            </a>
          </div>
        }
      />

      <StatTiles stats={stats} />

      <Tabs
        label="Council sections"
        tabs={COUNCIL_TABS}
        current={tab}
        base={base}
      />

      {tab === "members" ? (
        <Panel
          title="Members"
          description="The facilitator leads; members take part as their participation says."
        >
          <ParticipantRows
            organizationId={organizationId}
            people={people}
            versionsTab={`${base}?tab=versions`}
            detailed
          />
        </Panel>
      ) : tab === "versions" ? (
        <div className="space-y-6">
          <Panel
            title="Versions"
            description="Every version, newest first. One is published (new sessions use it) at a time; versions never change."
          >
            {byNumber.length === 0 ? (
              <Empty>No versions yet. Write the first one below.</Empty>
            ) : (
              <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                {byNumber.map((version) => (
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
                        Facilitated by{" "}
                        {agentName.get(version.facilitator.agentId) ??
                          "an unknown agent"}{" "}
                        · {plural(version.members.length, "member", "members")}{" "}
                        · {MODE_LABEL[version.settings.defaultMode]} by default
                        · by {nameOf(version.createdBy)}
                      </span>
                    </span>
                    {version.status === "draft" && active ? (
                      <ActionButton
                        action={publishCouncilVersionAction.bind(
                          null,
                          organizationId,
                          councilId,
                          version.id,
                        )}
                        label="Publish"
                        pendingLabel="Publishing…"
                        confirm={
                          published
                            ? `Publish version ${version.version}? Version ${published.version} is deprecated: sessions going on keep it.`
                            : undefined
                        }
                      />
                    ) : null}
                    <span className="w-28 shrink-0 text-right text-sm text-zinc-500">
                      {shortDate(version.publishedAt ?? version.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {active ? (
            <Panel
              title={`Write version ${(latest?.version ?? 0) + 1}`}
              description={
                latest
                  ? `Starts from version ${latest.version}. Only agents that are active and published can take part.`
                  : "Only agents that are active and published can take part."
              }
            >
              {choosable.length === 0 ? (
                <Empty>
                  No agent is active and published yet: publish one on the AI
                  workforce page first.
                </Empty>
              ) : (
                <CouncilVersionForm
                  action={createCouncilVersionAction.bind(
                    null,
                    organizationId,
                    councilId,
                  )}
                  agents={choosable}
                  defaults={fieldsFromVersion(latest)}
                  next={(latest?.version ?? 0) + 1}
                />
              )}
            </Panel>
          ) : null}
        </div>
      ) : tab === "activity" ? (
        <Panel
          title="Activity"
          description="What happened to this council in Agora."
        >
          <EventList events={events} now={now} />
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel
            title="Council charter"
            description="Purpose, and how it works together."
          >
            <div className="px-6 pb-6">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-5 py-4 dark:border-zinc-800 dark:bg-white/[0.02]">
                <p className="text-[11px] font-semibold tracking-[0.15em] text-zinc-500 uppercase">
                  Objective
                </p>
                <p className="mt-2 text-zinc-900 dark:text-zinc-100">
                  {council.description || (
                    <span className="italic text-zinc-500">No description</span>
                  )}
                </p>
              </div>
              <div className="mt-4">
                <Facts
                  facts={[
                    ["Facilitator", facilitator?.name ?? "—"],
                    [
                      "Default mode",
                      shown ? MODE_LABEL[shown.settings.defaultMode] : "—",
                    ],
                    [
                      "Allowed modes",
                      shown
                        ? [
                            shown.settings.allowDirectInteraction
                              ? "Direct"
                              : null,
                            "Facilitated",
                            shown.settings.allowDiscussion
                              ? "Deliberation"
                              : null,
                            shown.settings.allowPlanning ? "Planning" : null,
                            shown.settings.allowDelegation
                              ? "Delegation"
                              : null,
                          ]
                            .filter(Boolean)
                            .join(", ")
                        : "—",
                    ],
                    [
                      "Deliberation",
                      shown
                        ? `Up to ${plural(shown.discussion.maxRounds, "round", "rounds")}${
                            shown.discussion.requireFacilitatorConclusion
                              ? ", concluded by the facilitator"
                              : ""
                          }`
                        : "—",
                    ],
                    [
                      "Synthesis",
                      shown
                        ? shown.settings.requireSynthesis
                          ? "Required"
                          : "Optional"
                        : "—",
                    ],
                    ["Governance", "Agora · council versions"],
                    [
                      "Created",
                      `${shortDate(council.createdAt)} by ${nameOf(council.createdBy)}`,
                    ],
                  ]}
                />
              </div>
            </div>
          </Panel>
          <Panel
            title="Council members"
            description="The agents in this council."
            aside={<PanelLink href={`${base}?tab=members`}>View all</PanelLink>}
          >
            <ParticipantRows
              organizationId={organizationId}
              people={people.slice(0, 6)}
              versionsTab={`${base}?tab=versions`}
            />
          </Panel>
        </div>
      )}
    </div>
  );
}

/** The agents of a council; `detailed` adds each member's role and when it takes part. */
function ParticipantRows({
  organizationId,
  people,
  versionsTab,
  detailed = false,
}: {
  organizationId: string;
  people: Participant[];
  versionsTab: string;
  detailed?: boolean;
}) {
  if (people.length === 0) {
    return (
      <Empty>
        No version yet, so no members.{" "}
        <Link
          href={versionsTab}
          className="font-medium text-violet-600 dark:text-violet-400"
        >
          Write one
        </Link>
        .
      </Empty>
    );
  }
  return (
    <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {people.map((person) => (
        <li key={`${person.facilitator ? "f" : "m"}-${person.agentId}`}>
          <Link
            href={orgPath(organizationId, `/agents/${person.agentId}`)}
            className="flex items-start gap-4 px-6 py-3.5 hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
          >
            <RowIcon
              icon={<AgentIcon width={18} height={18} />}
              tint={tintOf(person.agentId)}
            />
            <span className="min-w-0 flex-1">
              <RowText
                title={person.name}
                detail={
                  person.facilitator
                    ? "Facilitator"
                    : PARTICIPATION_LABEL[person.participation ?? "required"]
                }
              />
              {detailed && (person.role || person.when) ? (
                <span className="mt-1 block text-sm text-zinc-500">
                  {person.role ? (
                    <span className="block">{person.role}</span>
                  ) : null}
                  {person.when ? (
                    <span className="block italic">When: {person.when}</span>
                  ) : null}
                </span>
              ) : null}
            </span>
            <span className="flex shrink-0 items-center gap-2 self-center">
              {person.facilitator ? (
                <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300">
                  Facilitator
                </span>
              ) : null}
              <AgentState person={person} />
              <ChevronRightIcon
                width={16}
                height={16}
                className="text-zinc-400"
              />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Whether the agent itself can take part: active with a published version. */
function AgentState({ person }: { person: Participant }) {
  if (person.agentStatus === "missing") return <Badge>Unknown agent</Badge>;
  if (person.agentStatus === "archived") return <Badge>Archived</Badge>;
  return person.agentPublished ? (
    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
      Active
    </span>
  ) : (
    <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
      Not published
    </span>
  );
}
