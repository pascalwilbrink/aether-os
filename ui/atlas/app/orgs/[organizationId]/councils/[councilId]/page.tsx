import Link from "next/link";
import { Suspense } from "react";

import {
  AgentIcon,
  ArrowUpRightIcon,
  ChevronRightIcon,
  CouncilIcon,
  IdBadgeIcon,
  ShieldCheckIcon,
  TargetIcon,
} from "@aether-os/harmonia";

import { loadAccess } from "@/lib/access";
import { agentActivity, type Publication } from "@/lib/agents";
import { getCouncil, listAgents, listCouncilVersions } from "@/lib/api/agora";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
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
import { EventList } from "../../../../components/event-list";
import { PublicationBadge } from "../../../../components/publication-badge";

type Props = PageProps<"/orgs/[organizationId]/councils/[councilId]">;

/**
 * A council (Agora, read only): its charter and how it works, its
 * facilitator and members, and what happened to it, in tabs (`?tab=`), from
 * its published version (else the newest draft). It's written, published
 * and archived in Iris ("Council settings").
 */
export default function CouncilPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the council" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { organizationId, councilId } = await params;
  const tab = tabFrom(COUNCIL_TABS, (await searchParams).tab);
  const base = orgPath(organizationId, `/councils/${councilId}`);
  const session = await requireAdmin(organizationId, base);
  const token = session.accessToken;
  const council = await orNotFound(getCouncil(token, organizationId, councilId));
  const [versions, agents, access] = await Promise.all([
    listCouncilVersions(token, organizationId, councilId),
    listAgents(token, organizationId),
    loadAccess(session, organizationId),
  ]);

  const memberName = new Map(access.members.map((m) => [m.userId, m.name]));
  const nameOf = (sub: string) => memberName.get(sub) ?? "Someone";
  const published = versions.find((v) => v.id === council.latestVersionId) ?? null;
  const drafts = versions.filter((v) => v.status === "draft");
  const publication: Publication = published ? "published" : drafts.length > 0 ? "draft" : "none";
  const shown = published ?? [...drafts].sort((a, b) => b.version - a.version)[0] ?? null;
  const people = shown ? participants(shown, agents) : [];
  const facilitator = people.find((p) => p.facilitator) ?? null;
  const members = people.filter((p) => !p.facilitator);
  const events = agentActivity(council, versions, nameOf, "Council");
  const now = new Date();
  const irisCouncil = `${config.irisUrl}/orgs/${organizationId}/councils/${councilId}`;

  const stats = [
    {
      label: "Status",
      value: council.status === "active" ? "Active" : "Archived",
      Icon: TargetIcon,
    },
    { label: "AI members", value: String(members.length), Icon: AgentIcon },
    { label: "Facilitator", value: facilitator?.name ?? "—", Icon: IdBadgeIcon },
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
            {publication === "published" ? null : <PublicationBadge publication={publication} />}
          </>
        }
        description={council.description}
        meta={[
          council.key,
          facilitator ? `Facilitated by ${facilitator.name}` : null,
          "Governed by Agora",
        ].filter((fact): fact is string => fact !== null)}
        action={
          <a
            href={irisCouncil}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-5 py-3 font-medium text-zinc-900 hover:border-zinc-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-100 dark:hover:border-zinc-500"
          >
            Council settings
            <ArrowUpRightIcon width={16} height={16} />
          </a>
        }
      />

      <StatTiles stats={stats} />

      <Tabs label="Council sections" tabs={COUNCIL_TABS} current={tab} base={base} />

      {tab === "members" ? (
        <Panel
          title="Members"
          description="The facilitator leads; members take part as their participation says."
        >
          <ParticipantRows organizationId={organizationId} people={people} detailed />
        </Panel>
      ) : tab === "activity" ? (
        <Panel title="Activity" description="What happened to this council in Agora.">
          <EventList events={events} now={now} />
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Council charter" description="Purpose, and how it works together.">
            <div className="px-6 pb-6">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-5 py-4 dark:border-zinc-800 dark:bg-white/[0.02]">
                <p className="text-[11px] font-semibold tracking-[0.15em] text-zinc-500 uppercase">
                  Objective
                </p>
                <p className="mt-2 text-zinc-900 dark:text-zinc-100">
                  {council.description || <span className="italic text-zinc-500">No description</span>}
                </p>
              </div>
              <div className="mt-4">
                <Facts
                  facts={[
                    ["Facilitator", facilitator?.name ?? "—"],
                    ["Default mode", shown ? MODE_LABEL[shown.settings.defaultMode] : "—"],
                    [
                      "Allowed modes",
                      shown
                        ? [
                            shown.settings.allowDirectInteraction ? "Direct" : null,
                            "Facilitated",
                            shown.settings.allowDiscussion ? "Deliberation" : null,
                            shown.settings.allowPlanning ? "Planning" : null,
                            shown.settings.allowDelegation ? "Delegation" : null,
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
                    ["Synthesis", shown ? (shown.settings.requireSynthesis ? "Required" : "Optional") : "—"],
                    ["Governance", "Agora · council versions"],
                    ["Created", `${shortDate(council.createdAt)} by ${nameOf(council.createdBy)}`],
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
            <ParticipantRows organizationId={organizationId} people={people.slice(0, 6)} />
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
  detailed = false,
}: {
  organizationId: string;
  people: Participant[];
  detailed?: boolean;
}) {
  if (people.length === 0) return <Empty>No version yet, so no members. Write one in Iris.</Empty>;
  return (
    <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {people.map((person) => (
        <li key={`${person.facilitator ? "f" : "m"}-${person.agentId}`}>
          <Link
            href={orgPath(organizationId, `/agents/${person.agentId}`)}
            className="flex items-start gap-4 px-6 py-3.5 hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
          >
            <RowIcon icon={<AgentIcon width={18} height={18} />} tint={tintOf(person.agentId)} />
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
                  {person.role ? <span className="block">{person.role}</span> : null}
                  {person.when ? <span className="block italic">When: {person.when}</span> : null}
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
              <ChevronRightIcon width={16} height={16} className="text-zinc-400" />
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
