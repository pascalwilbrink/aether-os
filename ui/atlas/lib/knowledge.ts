import type { Tone } from "@aether-os/harmonia";

import type {
  KnowledgeActor,
  KnowledgeAuditEntry,
  KnowledgeResource,
  KnowledgeResourceCreate,
  KnowledgeScope,
  KnowledgeSteward,
  KnowledgeType,
  KnowledgeVersionSummary,
} from "./api/episteme";
import type { Department, Person, Project, Team } from "./api/polis";

/** What the Knowledge and Reviews pages show and send (Episteme); pure, tested. */

export const KNOWLEDGE_TYPES: { value: KnowledgeType; label: string }[] = [
  { value: "policy", label: "Policy" },
  { value: "procedure", label: "Procedure" },
  {
    value: "standard_operating_procedure",
    label: "Standard operating procedure",
  },
  { value: "guideline", label: "Guideline" },
  { value: "handbook", label: "Handbook" },
  { value: "technical_documentation", label: "Technical documentation" },
  { value: "architecture_decision", label: "Architecture decision" },
  { value: "runbook", label: "Runbook" },
  { value: "onboarding", label: "Onboarding" },
  { value: "business_rule", label: "Business rule" },
  { value: "faq", label: "FAQ" },
  { value: "research", label: "Research" },
  { value: "principle", label: "Principle" },
  { value: "reference", label: "Reference" },
];

export const typeLabel = (type: KnowledgeType): string =>
  KNOWLEDGE_TYPES.find((entry) => entry.value === type)?.label ?? type;

export const RESOURCE_STATUS: Record<
  KnowledgeResource["status"],
  { label: string; tone: Tone; hint: string }
> = {
  draft: {
    label: "Not published",
    tone: "neutral",
    hint: "No version of it was ever published: agents and projects don't see it",
  },
  active: {
    label: "Published",
    tone: "good",
    hint: "Its published version is the one that counts",
  },
  under_review: {
    label: "Review due",
    tone: "waiting",
    hint: "Still counts, but it's due to be looked at again",
  },
  expired: {
    label: "Expired",
    tone: "bad",
    hint: "It has passed its end date",
  },
  superseded: {
    label: "Replaced",
    tone: "neutral",
    hint: "Another resource replaced it",
  },
  archived: {
    label: "Archived",
    tone: "neutral",
    hint: "Withdrawn from use, kept for the record",
  },
};

export const VERSION_STATE: Record<
  KnowledgeVersionSummary["state"],
  { label: string; tone: Tone }
> = {
  draft: { label: "Draft", tone: "neutral" },
  in_review: { label: "In review", tone: "waiting" },
  approved: { label: "Approved", tone: "active" },
  rejected: { label: "Rejected", tone: "bad" },
  published: { label: "Published", tone: "good" },
  superseded: { label: "Replaced", tone: "neutral" },
};

export const STEWARD_ROLES: {
  value: KnowledgeSteward["role"];
  label: string;
  hint: string;
}[] = [
  { value: "owner", label: "Owner", hint: "answers for it" },
  { value: "maintainer", label: "Maintainer", hint: "keeps it up to date" },
  { value: "reviewer", label: "Reviewer", hint: "is asked to look at changes" },
  { value: "approver", label: "Approver", hint: "approves changes" },
];

type Named = { id: string; name: string };

/** Who a resource belongs to, in words. */
export function ownedBy(
  resource: Pick<KnowledgeResource, "projectId" | "departmentId">,
  departments: readonly Named[],
  projects: readonly Named[],
): string {
  if (resource.projectId) {
    return (
      projects.find((p) => p.id === resource.projectId)?.name ??
      "Unknown project"
    );
  }
  if (resource.departmentId) {
    return (
      departments.find((d) => d.id === resource.departmentId)?.name ??
      "Unknown department"
    );
  }
  return "Organization";
}

export interface KnowledgeRow {
  id: string;
  title: string;
  type: KnowledgeType;
  tags: string[];
  ownedBy: string;
  /** Its owners' names (who answers for it). */
  owners: string[];
  status: KnowledgeResource["status"];
  /** A version being written or reviewed. */
  open: { number: number; state: "draft" | "in_review" } | null;
  updatedAt: string;
}

export function knowledgeRows(
  resources: readonly KnowledgeResource[],
  persons: readonly Person[],
  departments: readonly Named[],
  projects: readonly Named[],
): KnowledgeRow[] {
  const names = new Map(persons.map((person) => [person.id, person.name]));
  return resources.map((resource) => ({
    id: resource.id,
    title: resource.title,
    type: resource.knowledgeType,
    tags: resource.tags,
    ownedBy: ownedBy(resource, departments, projects),
    owners: resource.stewards
      .filter((steward) => steward.role === "owner")
      .map((steward) => names.get(steward.personId) ?? "Deleted person"),
    status: resource.status,
    open: resource.openVersion
      ? {
          number: resource.openVersion.number,
          state:
            resource.openVersion.state === "in_review" ? "in_review" : "draft",
        }
      : null,
    updatedAt: resource.updatedAt,
  }));
}

/** `current` is everything but the archived. */
export type KnowledgeStatusFilter =
  "current" | "published" | "draft" | "in_review" | "archived";

export interface KnowledgeFilter {
  query: string;
  type: KnowledgeType | "all";
  status: KnowledgeStatusFilter;
}

export function filterKnowledge(
  rows: readonly KnowledgeRow[],
  { query, type, status }: KnowledgeFilter,
): KnowledgeRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (type !== "all" && row.type !== type) return false;
    if ((row.status === "archived") !== (status === "archived")) return false;
    if (status === "published" && row.status !== "active") return false;
    if (status === "draft" && row.open?.state !== "draft") return false;
    if (status === "in_review" && row.open?.state !== "in_review") return false;
    const text = [
      row.title,
      typeLabel(row.type),
      row.ownedBy,
      ...row.owners,
      ...row.tags,
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * Whether one of its versions may be approved and waiting to be published:
 * there are versions after the published one that aren't the open one. The
 * resource only names its published and open versions, so the others have to
 * be read to know (they may have been rejected).
 */
export function mayHaveApproved(resource: KnowledgeResource): boolean {
  if (resource.status === "archived") return false;
  const newer =
    resource.latestVersionNumber -
    (resource.publishedVersion?.number ?? 0) -
    (resource.openVersion ? 1 : 0);
  return newer > 0;
}

/** The approved version waiting to be published (the newest). */
export const approvedOf = (
  versions: readonly KnowledgeVersionSummary[],
): KnowledgeVersionSummary | null =>
  versions
    .filter((version) => version.state === "approved")
    .sort((a, b) => b.number - a.number)[0] ?? null;

/** The persons of Polis the signed-in user is. */
export const personsOfUser = (
  persons: readonly Person[],
  sub: string,
): Set<string> =>
  new Set(persons.filter((p) => p.userId === sub).map((p) => p.id));

const holds = (
  resource: Pick<KnowledgeResource, "stewards">,
  me: ReadonlySet<string>,
  roles: readonly KnowledgeSteward["role"][],
) =>
  resource.stewards.some(
    (steward) => roles.includes(steward.role) && me.has(steward.personId),
  );

/**
 * What an owner or admin (the only people in Atlas) may do with a version,
 * as Episteme decides it: its author, owners and maintainers edit, submit
 * and withdraw; its approvers approve, or anyone here when it has none.
 */
export function mayDo(
  resource: Pick<KnowledgeResource, "stewards">,
  version: Pick<KnowledgeVersionSummary, "authoredBy">,
  sub: string,
  me: ReadonlySet<string>,
): { edit: boolean; approve: boolean } {
  const approvers = resource.stewards.some((s) => s.role === "approver");
  return {
    edit:
      version.authoredBy.sub === sub ||
      holds(resource, me, ["owner", "maintainer"]),
    approve: !approvers || holds(resource, me, ["approver"]),
  };
}

/** The version the page shows: the one asked for, else the published, else the newest. */
export function shownVersion(
  versions: readonly KnowledgeVersionSummary[],
  asked: string | string[] | undefined,
  resource: KnowledgeResource,
): KnowledgeVersionSummary | null {
  return (
    versions.find((version) => version.id === asked) ??
    versions.find((version) => version.id === resource.publishedVersion?.id) ??
    versions[0] ??
    null
  );
}

// --- Forms ---

/** Markdown from a textarea: browsers send CRLF, which would change every line in a comparison. */
export const contentOf = (form: FormData): string =>
  String(form.get("content") ?? "").replace(/\r\n?/g, "\n");

const TAG = /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/;

/** Tags separated by commas or spaces, each once; or what's wrong with them. */
export function tagsFrom(text: string): string[] | { error: string } {
  const tags = [
    ...new Set(
      text
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((tag) => tag.toLowerCase()),
    ),
  ];
  const wrong = tags.find((tag) => tag.length > 50 || !TAG.test(tag));
  if (wrong) {
    return {
      error: `"${wrong}" isn't a tag: letters, digits and single dashes, at most 50.`,
    };
  }
  return tags.length > 20 ? { error: "At most 20 tags." } : tags;
}

/** Who owns it, from the form's one choice: "", `department:<id>` or `project:<id>`. */
export function ownerFrom(
  value: string,
): Pick<KnowledgeResourceCreate, "projectId" | "departmentId"> {
  const [kind, id] = value.split(":");
  if (kind === "department" && id) return { departmentId: id };
  if (kind === "project" && id) return { projectId: id };
  return {};
}

/** A new resource from its form, or what's wrong with it. */
export function resourceFrom(
  form: FormData,
): KnowledgeResourceCreate | { error: string } {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const type = KNOWLEDGE_TYPES.find((t) => t.value === text("knowledgeType"));
  if (!type) return { error: "Choose what kind of knowledge it is." };
  if (!text("title")) return { error: "Give it a title." };
  if (!text("ownerId")) return { error: "Choose who answers for it." };
  const tags = tagsFrom(text("tags"));
  if ("error" in tags) return tags;
  const content = contentOf(form);
  if (!content.trim()) return { error: "Write what it says." };
  const stewards: KnowledgeSteward[] = [
    { role: "owner", personId: text("ownerId") },
  ];
  if (text("approverId")) {
    stewards.push({ role: "approver", personId: text("approverId") });
  }
  return {
    ...ownerFrom(text("ownedBy")),
    knowledgeType: type.value,
    title: text("title"),
    description: text("description") || null,
    tags,
    stewards,
    content,
  };
}

/** The stewards' rows (a `person` and a `role` each), each once; at least one owner. */
export function stewardsFrom(
  form: FormData,
): KnowledgeSteward[] | { error: string } {
  const roles = form.getAll("role").map(String);
  const seen = new Set<string>();
  const stewards: KnowledgeSteward[] = [];
  form.getAll("person").forEach((person, index) => {
    const personId = String(person);
    const role = STEWARD_ROLES.find((r) => r.value === roles[index])?.value;
    if (!personId || !role || seen.has(`${role}:${personId}`)) return;
    seen.add(`${role}:${personId}`);
    stewards.push({ role, personId });
  });
  return stewards.some((steward) => steward.role === "owner")
    ? stewards
    : { error: "It needs at least one owner." };
}

const SCOPE_TYPES: KnowledgeScope["type"][] = ["department", "team", "project"];

/** The checked scopes (`department:<id>`, …). */
export const scopesFrom = (form: FormData): KnowledgeScope[] =>
  [...new Set(form.getAll("scope").map(String))].flatMap((value) => {
    const [kind, id] = value.split(":");
    const type = SCOPE_TYPES.find((t) => t === kind);
    return type && id ? [{ type, id }] : [];
  });

export interface ScopeGroup {
  label: string;
  options: { value: string; label: string }[];
}

/** What a resource can apply to: what's active, and what's chosen already. */
export function scopeGroups(
  chosen: readonly KnowledgeScope[],
  departments: readonly Pick<Department, "id" | "name" | "status">[],
  teams: readonly Pick<Team, "id" | "name" | "status">[],
  projects: readonly Pick<Project, "id" | "name" | "status">[],
): ScopeGroup[] {
  const group = (
    label: string,
    type: KnowledgeScope["type"],
    items: readonly { id: string; name: string; status: string }[],
  ): ScopeGroup => ({
    label,
    options: items
      .filter(
        (item) =>
          item.status === "active" ||
          chosen.some((scope) => scope.type === type && scope.id === item.id),
      )
      .map((item) => ({
        value: `${type}:${item.id}`,
        label: item.status === "active" ? item.name : `${item.name} (archived)`,
      })),
  });
  return [
    group("Departments", "department", departments),
    group("Teams", "team", teams),
    group("Projects", "project", projects),
  ].filter(({ options }) => options.length > 0);
}

// --- What happened ---

/** Who did it, by name where it's known. */
export function actorName(
  actor: KnowledgeActor | null,
  names: ReadonlyMap<string, string>,
): string {
  if (!actor) return "Episteme";
  if (actor.agentId) return names.get(actor.agentId) ?? "An agent";
  return (
    names.get(actor.sub) ??
    (actor.subType === "user"
      ? "Someone who left"
      : actor.subType === "service_account"
        ? "A service account"
        : "Aether-os")
  );
}

/** What was done; `{v}` is the version it was done to. */
const AUDIT: Record<KnowledgeAuditEntry["action"], string> = {
  resource_created: "created it",
  resource_updated: "changed its details",
  scopes_changed: "changed where it applies",
  stewards_changed: "changed who answers for it",
  resource_archived: "archived it",
  resource_deleted: "deleted it",
  version_created: "started {v}",
  version_edited: "edited {v}",
  version_submitted: "submitted {v} for review",
  version_withdrawn: "took {v} back from review",
  version_approved: "approved {v}",
  version_rejected: "rejected {v}",
  changes_requested: "asked for changes to {v}",
  version_published: "published {v}",
  version_superseded: "replaced {v}",
};

/** A change as a sentence: "Ada submitted version 2 for review". */
export function auditSentence(
  entry: Pick<KnowledgeAuditEntry, "action" | "actor" | "versionId">,
  names: ReadonlyMap<string, string>,
  versions: readonly Pick<KnowledgeVersionSummary, "id" | "number">[],
): string {
  const number = versions.find((v) => v.id === entry.versionId)?.number;
  const about = number ? `version ${number}` : "a version";
  return `${actorName(entry.actor, names)} ${AUDIT[entry.action].replace("{v}", about)}`;
}

export interface DiffLine {
  kind: "added" | "removed" | "same" | "gap";
  text: string;
}

/** A unified diff as lines to show, without its file headers. */
export function diffLines(diff: string): DiffLine[] {
  const lines = diff.replace(/\n$/, "").split("\n");
  const first = lines.findIndex((line) => line.startsWith("@@"));
  if (first < 0) return [];
  return lines.slice(first).flatMap((line): DiffLine[] => {
    if (line.startsWith("@@")) return [{ kind: "gap", text: line }];
    if (line.startsWith("\\")) return [];
    if (line.startsWith("+")) return [{ kind: "added", text: line.slice(1) }];
    if (line.startsWith("-")) return [{ kind: "removed", text: line.slice(1) }];
    return [{ kind: "same", text: line.slice(1) }];
  });
}
