/**
 * The Policies page: Themis's policy sets (the organization's, each
 * project's and agent sets), their versions in a line, the agents whose
 * published version pins an agent set, and what needs attention. Tested
 * (`policies.test.ts`).
 */

type Scope = "organization" | "project" | "agent";
type VersionStatus = "draft" | "published" | "deprecated";

interface PolicySetLike {
  id: string;
  scope: Scope;
  projectId: string | null;
  name: string;
  description: string;
  status: "active" | "archived";
  publishedVersionId: string | null;
  updatedAt: string;
}

interface VersionLike {
  id: string;
  version: number;
  status: VersionStatus;
  modules: { path: string }[];
  publishedAt: string | null;
}

/** An agent's published version and the policy set version it pins. */
export interface AgentPin {
  id: string;
  name: string;
  policySetVersionId: string | null;
}

export const SCOPES: { value: Scope; label: string; description: string }[] = [
  {
    value: "organization",
    label: "The organization",
    description: "Applies to every run in the organization.",
  },
  {
    value: "project",
    label: "Projects",
    description: "Applies to the runs of one project.",
  },
  {
    value: "agent",
    label: "Agents",
    description:
      "Applies to the runs of the agent versions that pin a version of it.",
  },
];

export interface PolicySetRow {
  id: string;
  name: string;
  description: string;
  scope: Scope;
  /** The project's name for a project set; null otherwise. */
  project: { id: string; name: string } | null;
  status: "active" | "archived";
  published: {
    version: number;
    modules: number;
    publishedAt: string | null;
  } | null;
  /** The newest draft's number, waiting to be published. */
  draft: number | null;
  versions: number;
  /** Agents whose published version pins a version of this set. */
  pinnedBy: { id: string; name: string; version: number; current: boolean }[];
  updatedAt: string;
}

export function policySetRows(
  sets: PolicySetLike[],
  versionsOf: Map<string, VersionLike[]>,
  projectNames: Map<string, string>,
  agents: AgentPin[],
): PolicySetRow[] {
  return sets
    .map((set) => {
      const versions = versionsOf.get(set.id) ?? [];
      const byId = new Map(versions.map((v) => [v.id, v]));
      const published = set.publishedVersionId
        ? byId.get(set.publishedVersionId)
        : undefined;
      const drafts = versions
        .filter((v) => v.status === "draft")
        .map((v) => v.version);
      return {
        id: set.id,
        name: set.name,
        description: set.description,
        scope: set.scope,
        project:
          set.scope === "project" && set.projectId
            ? {
                id: set.projectId,
                name:
                  projectNames.get(set.projectId) ?? "A project you can't see",
              }
            : null,
        status: set.status,
        published: published
          ? {
              version: published.version,
              modules: published.modules.length,
              publishedAt: published.publishedAt,
            }
          : null,
        draft: drafts.length ? Math.max(...drafts) : null,
        versions: versions.length,
        pinnedBy: agents.flatMap((agent) => {
          const pinned = agent.policySetVersionId
            ? byId.get(agent.policySetVersionId)
            : undefined;
          return pinned
            ? [
                {
                  id: agent.id,
                  name: agent.name,
                  version: pinned.version,
                  current: pinned.id === set.publishedVersionId,
                },
              ]
            : [];
        }),
        updatedAt: set.updatedAt,
      };
    })
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        (a.project?.name ?? "").localeCompare(b.project?.name ?? "") ||
        a.name.localeCompare(b.name),
    );
}

/** The rows by scope, in SCOPES' order, leaving out empty groups. */
export const policyGroups = (rows: PolicySetRow[]) =>
  SCOPES.map((scope) => ({
    ...scope,
    rows: rows.filter((row) => row.scope === scope.value),
  })).filter((group) => group.rows.length > 0);

/** What the set's state means, in a few words. */
export function policySetState(row: PolicySetRow): {
  label: string;
  tone: "good" | "warn" | "muted";
} {
  if (row.status === "archived") return { label: "Archived", tone: "muted" };
  if (row.published)
    return { label: `Version ${row.published.version} applies`, tone: "good" };
  if (row.scope === "agent")
    return { label: "Nothing published to pin", tone: "warn" };
  return { label: "Not enforced: nothing published", tone: "warn" };
}

export interface PolicyAttention {
  key: string;
  text: string;
}

export function policyAttention(rows: PolicySetRow[]): PolicyAttention[] {
  const active = rows.filter((row) => row.status === "active");
  return [
    ...active
      .filter((row) => !row.published && row.scope !== "agent")
      .map((row) => ({
        key: `unpublished:${row.id}`,
        text: `${row.name} has no published version, so it isn't enforced${row.draft ? `: version ${row.draft} is a draft` : ""}.`,
      })),
    ...active.flatMap((row) =>
      row.pinnedBy
        .filter((pin) => !pin.current)
        .map((pin) => ({
          key: `stale:${row.id}:${pin.id}`,
          text: `${pin.name} pins version ${pin.version} of ${row.name}, not the published one${row.published ? ` (${row.published.version})` : ""}.`,
        })),
    ),
    ...rows
      .filter((row) => row.status === "archived" && row.pinnedBy.length > 0)
      .map((row) => ({
        key: `archived:${row.id}`,
        text: `${row.name} is archived, but ${row.pinnedBy.map((p) => p.name).join(", ")} still ${row.pinnedBy.length === 1 ? "pins" : "pin"} it.`,
      })),
  ];
}

export function policyTotals(rows: PolicySetRow[]) {
  const active = rows.filter((row) => row.status === "active");
  return {
    sets: active.length,
    enforced: active.filter((row) => row.published).length,
    drafts: active.filter((row) => row.draft !== null).length,
    pinningAgents: new Set(
      rows.flatMap((row) => row.pinnedBy.map((pin) => pin.id)),
    ).size,
  };
}
