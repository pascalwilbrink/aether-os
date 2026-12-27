/**
 * The councils directory: each of Agora's councils with its published
 * version (else its newest draft): the facilitator, the member agents and
 * how it may work; searching and filtering it in the browser. Tested
 * (`councils.test.ts`).
 */
import type { Publication } from "./agents";

type Mode = "direct" | "facilitated" | "discussion" | "planning" | "delegation";
type Participation = "required" | "conditional" | "optional";

export interface CouncilCard {
  id: string;
  key: string;
  name: string;
  description: string;
  status: "active" | "archived";
  publication: Publication;
  /** The version described: the published one, else the newest draft. */
  version: number | null;
  facilitator: { id: string; name: string } | null;
  members: { id: string; name: string; participation: Participation }[];
  /** The modes its settings allow (facilitated always). */
  modes: Mode[];
  createdAt: string;
}

interface VersionLike {
  id: string;
  version: number;
  status: "draft" | "published" | "deprecated";
  facilitator: { agentId: string };
  members: { agentId: string; participation: Participation }[];
  settings: {
    allowDirectInteraction: boolean;
    allowDiscussion: boolean;
    allowPlanning: boolean;
    allowDelegation: boolean;
  };
}

export const MODE_LABEL: Record<Mode, string> = {
  direct: "Direct",
  facilitated: "Facilitated",
  discussion: "Deliberation",
  planning: "Planning",
  delegation: "Delegation",
};

const modesOf = (settings: VersionLike["settings"]): Mode[] => [
  ...(settings.allowDirectInteraction ? (["direct"] as const) : []),
  "facilitated",
  ...(settings.allowDiscussion ? (["discussion"] as const) : []),
  ...(settings.allowPlanning ? (["planning"] as const) : []),
  ...(settings.allowDelegation ? (["delegation"] as const) : []),
];

export function councilCards(
  councils: {
    id: string;
    key: string;
    name: string;
    description: string;
    status: "active" | "archived";
    latestVersionId: string | null;
    createdAt: string;
  }[],
  versions: Map<string, VersionLike[]>,
  agents: { id: string; name: string }[],
): CouncilCard[] {
  const agentName = new Map(agents.map((agent) => [agent.id, agent.name]));
  const nameOf = (id: string) => agentName.get(id) ?? "Unknown agent";
  return councils
    .map((council) => {
      const all = versions.get(council.id) ?? [];
      const published =
        all.find((v) => v.id === council.latestVersionId) ?? null;
      const drafts = all.filter((v) => v.status === "draft");
      const shown =
        published ??
        [...drafts].sort((a, b) => b.version - a.version)[0] ??
        null;
      return {
        id: council.id,
        key: council.key,
        name: council.name,
        description: council.description,
        status: council.status,
        publication: (published
          ? "published"
          : drafts.length > 0
            ? "draft"
            : "none") as Publication,
        version: shown?.version ?? null,
        facilitator: shown
          ? {
              id: shown.facilitator.agentId,
              name: nameOf(shown.facilitator.agentId),
            }
          : null,
        members:
          shown?.members.map((m) => ({
            id: m.agentId,
            name: nameOf(m.agentId),
            participation: m.participation,
          })) ?? [],
        modes: shown ? modesOf(shown.settings) : [],
        createdAt: council.createdAt,
      };
    })
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        a.name.localeCompare(b.name),
    );
}

export type CouncilStatusFilter = "active" | "archived" | "all";

/** Councils matching a search (name, key, description, facilitator, members) and a status. */
export function filterCouncils(
  cards: CouncilCard[],
  query: string,
  status: CouncilStatusFilter,
): CouncilCard[] {
  const needle = query.trim().toLowerCase();
  return cards.filter(
    (card) =>
      (status === "all" || card.status === status) &&
      (needle === "" ||
        [
          card.name,
          card.key,
          card.description,
          card.facilitator?.name ?? "",
          ...card.members.map((m) => m.name),
        ].some((text) => text.toLowerCase().includes(needle))),
  );
}

export function councilTotals(cards: CouncilCard[]) {
  const active = cards.filter((card) => card.status === "active");
  return {
    total: cards.length,
    active: active.length,
    published: active.filter((card) => card.publication === "published").length,
    /** Different agents in active councils, facilitators included. */
    agents: new Set(
      active.flatMap((card) => [
        ...(card.facilitator ? [card.facilitator.id] : []),
        ...card.members.map((m) => m.id),
      ]),
    ).size,
  };
}

// --- A council's page ---

export type CouncilTab = "overview" | "members" | "versions" | "activity";

export const COUNCIL_TABS: {
  key: CouncilTab;
  label: string;
  soon?: boolean;
}[] = [
  { key: "overview", label: "Overview" },
  { key: "members", label: "Members" },
  { key: "versions", label: "Versions" },
  { key: "activity", label: "Activity" },
];

export const PARTICIPATION_LABEL: Record<Participation, string> = {
  required: "Always takes part",
  conditional: "Takes part when it applies",
  optional: "Only when invited",
};

export interface Participant {
  agentId: string;
  name: string;
  description: string;
  facilitator: boolean;
  participation: Participation | null;
  /** What it's there for in this council, and when (for a conditional member). */
  role: string | null;
  when: string | null;
  /** The agent itself: archived, or without a published version, it can't take part. */
  agentStatus: "active" | "archived" | "missing";
  agentPublished: boolean;
}

/** The facilitator first, then the members in the version's order, with what's known of each agent. */
export function participants(
  version: {
    facilitator: { agentId: string };
    members: {
      agentId: string;
      participation: Participation;
      role?: string;
      when?: string;
    }[];
  },
  agents: {
    id: string;
    name: string;
    description: string;
    status: "active" | "archived";
    latestVersionId: string | null;
  }[],
): Participant[] {
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const describe = (agentId: string) => {
    const agent = byId.get(agentId);
    return {
      agentId,
      name: agent?.name ?? "Unknown agent",
      description: agent?.description ?? "",
      agentStatus: agent ? agent.status : ("missing" as const),
      agentPublished: agent?.latestVersionId != null,
    };
  };
  return [
    {
      ...describe(version.facilitator.agentId),
      facilitator: true,
      participation: null,
      role: null,
      when: null,
    },
    ...version.members.map((member) => ({
      ...describe(member.agentId),
      facilitator: false,
      participation: member.participation,
      role: member.role ?? null,
      when: member.when ?? null,
    })),
  ];
}
