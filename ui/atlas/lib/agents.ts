/**
 * The agents directory: each of Agora's agents with its published version
 * (model, capabilities, tools, skills) and its other versions, and searching
 * and filtering it in the browser. Tested (`agents.test.ts`).
 */

/** Published: a version runs; draft: only drafts; none: no version yet. */
export type Publication = "published" | "draft" | "none";

export interface AgentCard {
  id: string;
  name: string;
  description: string;
  status: "active" | "archived";
  publication: Publication;
  /** The published version's number, model and what it can use. */
  version: number | null;
  model: string | null;
  capabilities: string[];
  tools: string[];
  skills: string[];
  versions: number;
  drafts: number;
  updatedAt: string;
}

interface VersionLike {
  id: string;
  version: number;
  status: "draft" | "published" | "deprecated";
  model: { provider: string; model: string };
  capabilities: string[];
  tools: { name: string; enabled: boolean }[];
  skills: { name: string; enabled: boolean }[];
  createdAt: string;
}

export function agentCards(
  agents: {
    id: string;
    name: string;
    description: string;
    status: "active" | "archived";
    latestVersionId: string | null;
    updatedAt: string;
  }[],
  versions: Map<string, VersionLike[]>,
): AgentCard[] {
  return agents
    .map((agent) => {
      const all = versions.get(agent.id) ?? [];
      const published = all.find((v) => v.id === agent.latestVersionId) ?? null;
      const drafts = all.filter((v) => v.status === "draft").length;
      const latestChange = [
        agent.updatedAt,
        ...all.map((v) => v.createdAt),
      ].sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      return {
        id: agent.id,
        name: agent.name,
        description: agent.description,
        status: agent.status,
        publication: (published
          ? "published"
          : drafts > 0
            ? "draft"
            : "none") as Publication,
        version: published?.version ?? null,
        model: published ? published.model.model : null,
        capabilities: published?.capabilities ?? [],
        tools:
          published?.tools.filter((t) => t.enabled).map((t) => t.name) ?? [],
        skills:
          published?.skills.filter((s) => s.enabled).map((s) => s.name) ?? [],
        versions: all.length,
        drafts,
        updatedAt: latestChange,
      };
    })
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        a.name.localeCompare(b.name),
    );
}

/** What a card shows as chips: capabilities, then tool servers, then skills, once each. */
export const chipsOf = (card: AgentCard): string[] => [
  ...new Set([...card.capabilities, ...card.tools, ...card.skills]),
];

export type AgentStatusFilter = "active" | "archived" | "all";
export type PublicationFilter = Publication | "all";

/** Agents matching a search (name, description, model, chips), a status and a publication. */
export function filterAgents(
  cards: AgentCard[],
  query: string,
  status: AgentStatusFilter,
  publication: PublicationFilter,
): AgentCard[] {
  const needle = query.trim().toLowerCase();
  return cards.filter(
    (card) =>
      (status === "all" || card.status === status) &&
      (publication === "all" || card.publication === publication) &&
      (needle === "" ||
        [card.name, card.description, card.model ?? "", ...chipsOf(card)].some(
          (text) => text.toLowerCase().includes(needle),
        )),
  );
}

export function agentTotals(cards: AgentCard[]) {
  const active = cards.filter((card) => card.status === "active");
  return {
    total: cards.length,
    active: active.length,
    published: active.filter((card) => card.publication === "published").length,
    /** Active agents that can't run: no published version. */
    needsAttention: active.filter((card) => card.publication !== "published")
      .length,
  };
}

// --- An agent's page ---

export type AgentTab =
  | "overview"
  | "configuration"
  | "capabilities"
  | "organization"
  | "evaluations"
  | "deployments"
  | "versions"
  | "activity";

export const AGENT_TABS: { key: AgentTab; label: string; soon?: boolean }[] = [
  { key: "overview", label: "Overview" },
  { key: "configuration", label: "Configuration" },
  { key: "capabilities", label: "Capabilities" },
  { key: "organization", label: "Organization" },
  { key: "evaluations", label: "Evaluations", soon: true },
  { key: "deployments", label: "Deployments", soon: true },
  { key: "versions", label: "Versions" },
  { key: "activity", label: "Activity" },
];

export interface AgentEvent {
  key: string;
  kind: "created" | "version" | "published" | "archived";
  title: string;
  detail: string;
  at: string;
}

/**
 * What happened to an agent (or a council: `noun`), newest first, from
 * Agora's record: it was created, each version written and published, and
 * archived. Who did it is named by `nameOf` (a Pistis `sub`).
 */
export function agentActivity(
  agent: {
    status: string;
    createdAt: string;
    updatedAt: string;
    createdBy: string;
  },
  versions: {
    id: string;
    version: number;
    status: string;
    createdAt: string;
    createdBy: string;
    publishedAt: string | null;
  }[],
  nameOf: (sub: string) => string,
  noun = "Agent",
): AgentEvent[] {
  const events: AgentEvent[] = [
    {
      key: "created",
      kind: "created",
      title: `${noun} created`,
      detail: `Agora · ${nameOf(agent.createdBy)}`,
      at: agent.createdAt,
    },
  ];
  for (const version of versions) {
    events.push({
      key: `version-${version.id}`,
      kind: "version",
      title: `Version ${version.version} written`,
      detail: `Agora · ${nameOf(version.createdBy)}`,
      at: version.createdAt,
    });
    if (version.publishedAt) {
      events.push({
        key: `published-${version.id}`,
        kind: "published",
        title: `Version ${version.version} published`,
        detail:
          version.status === "deprecated"
            ? "Agora · since deprecated"
            : "Agora · in use in Hephaestus",
        at: version.publishedAt,
      });
    }
  }
  if (agent.status === "archived") {
    events.push({
      key: "archived",
      kind: "archived",
      title: `${noun} archived`,
      detail: "Agora",
      at: agent.updatedAt,
    });
  }
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

interface VersionShape {
  model: { provider: string; model: string };
  instructions: string;
  capabilities: string[];
  tools: { name: string; enabled: boolean }[];
  skills: { name: string; version: string; enabled: boolean }[];
  runtime: {
    executionMode: string;
    sandboxRequired: boolean;
    networkAccess?: string;
  };
}

/**
 * What a version changed from the one before it, in short ("Model: gpt-5;
 * added github"), since Agora keeps no change notes. The first is "First version".
 */
export function versionChanges(
  previous: VersionShape | null,
  current: VersionShape,
): string {
  if (!previous) return "First version";
  const changes: string[] = [];
  if (
    previous.model.provider !== current.model.provider ||
    previous.model.model !== current.model.model
  ) {
    changes.push(`model ${current.model.model}`);
  }
  if (previous.instructions !== current.instructions)
    changes.push("instructions");
  const names = (entries: { name: string; enabled: boolean }[]) =>
    entries.filter((e) => e.enabled).map((e) => e.name);
  const before = new Set([
    ...previous.capabilities,
    ...names(previous.tools),
    ...names(previous.skills),
  ]);
  const after = new Set([
    ...current.capabilities,
    ...names(current.tools),
    ...names(current.skills),
  ]);
  const added = [...after].filter((x) => !before.has(x));
  const removed = [...before].filter((x) => !after.has(x));
  if (added.length > 0) changes.push(`added ${added.join(", ")}`);
  if (removed.length > 0) changes.push(`removed ${removed.join(", ")}`);
  const skillVersions = current.skills.filter((s) =>
    previous.skills.some((p) => p.name === s.name && p.version !== s.version),
  );
  if (skillVersions.length > 0) {
    changes.push(
      skillVersions.map((s) => `${s.name} v${s.version}`).join(", "),
    );
  }
  if (
    previous.runtime.executionMode !== current.runtime.executionMode ||
    previous.runtime.sandboxRequired !== current.runtime.sandboxRequired ||
    (previous.runtime.networkAccess ?? "none") !==
      (current.runtime.networkAccess ?? "none")
  ) {
    changes.push("runtime");
  }
  if (changes.length === 0) return "No changes";
  const text = changes.join("; ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
