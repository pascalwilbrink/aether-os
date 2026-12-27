import type {
  KnowledgeAuditEntry,
  KnowledgeResource,
  KnowledgeScope,
  KnowledgeSteward,
} from "./api/episteme";
import type { components } from "./api/generated/episteme-api";

/**
 * Governing the organization's knowledge (Episteme): labels, what needs
 * attention, the list's filters, the breakdown by owner and team, the
 * review queue, and the stewards' and scopes' forms. Tested
 * (`governance.test.ts`).
 */

type Schemas = components["schemas"];
export type KnowledgeType = Schemas["KnowledgeType"];
export type ResourceStatus = Schemas["KnowledgeResourceStatus"];
export type VersionState = Schemas["KnowledgeVersionState"];
export type StewardRole = Schemas["KnowledgeStewardRole"];

const DAY = 24 * 60 * 60 * 1000;

export const KNOWLEDGE_TYPES: { value: KnowledgeType; label: string }[] = [
  { value: "policy", label: "Policy" },
  { value: "procedure", label: "Procedure" },
  {
    value: "standard_operating_procedure",
    label: "Standard operating procedure",
  },
  { value: "guideline", label: "Guideline" },
  { value: "handbook", label: "Handbook" },
  { value: "runbook", label: "Runbook" },
  { value: "technical_documentation", label: "Technical documentation" },
  { value: "architecture_decision", label: "Architecture decision" },
  { value: "onboarding", label: "Onboarding" },
  { value: "business_rule", label: "Business rule" },
  { value: "faq", label: "FAQ" },
  { value: "research", label: "Research" },
  { value: "principle", label: "Principle" },
  { value: "reference", label: "Reference" },
];

export const knowledgeTypeLabel = (type: string) =>
  KNOWLEDGE_TYPES.find((entry) => entry.value === type)?.label ?? type;

const NEUTRAL = "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";
const GREEN =
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300";
const AMBER =
  "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
const BLUE = "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300";
const RED = "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300";

export const RESOURCE_STATUSES: {
  value: ResourceStatus;
  label: string;
  classes: string;
}[] = [
  { value: "draft", label: "Not published yet", classes: NEUTRAL },
  { value: "active", label: "Published", classes: GREEN },
  { value: "under_review", label: "Review due", classes: AMBER },
  { value: "expired", label: "Expired", classes: RED },
  { value: "superseded", label: "Superseded", classes: NEUTRAL },
  { value: "archived", label: "Archived", classes: NEUTRAL },
];

export const resourceStatus = (status: string) =>
  RESOURCE_STATUSES.find((entry) => entry.value === status) ?? {
    value: status,
    label: status,
    classes: NEUTRAL,
  };

const VERSION_STATES: Record<VersionState, { label: string; classes: string }> =
  {
    draft: { label: "Draft", classes: NEUTRAL },
    in_review: { label: "In review", classes: BLUE },
    approved: { label: "Approved", classes: AMBER },
    rejected: { label: "Rejected", classes: RED },
    published: { label: "Published", classes: GREEN },
    superseded: { label: "Superseded", classes: NEUTRAL },
  };
export const versionState = (state: VersionState) => VERSION_STATES[state];

export const STEWARD_ROLES: {
  value: StewardRole;
  label: string;
  hint: string;
}[] = [
  { value: "owner", label: "Owner", hint: "accountable; at least one" },
  { value: "maintainer", label: "Maintainer", hint: "edits drafts" },
  { value: "reviewer", label: "Reviewer", hint: "asked to review" },
  { value: "approver", label: "Approver", hint: "approves versions" },
];
export const stewardRoleLabel = (role: string) =>
  STEWARD_ROLES.find((entry) => entry.value === role)?.label ?? role;

/** Whether a published version is searchable in Seshat, in words and colour. */
export function indexingOf(
  version: KnowledgeResource["publishedVersion"],
): { label: string; classes: string; error?: string } | null {
  const indexing = version?.indexing;
  if (!indexing) return null;
  if (indexing.status === "indexed")
    return { label: "Searchable", classes: GREEN };
  if (indexing.status === "failed")
    return {
      label: "Indexing failed",
      classes: RED,
      error: indexing.error ?? undefined,
    };
  return { label: "Being indexed", classes: AMBER };
}

// --- Owners ---

export type Owner =
  | { kind: "organization" }
  | { kind: "project"; id: string }
  | { kind: "department"; id: string };

export const ownerOf = (
  resource: Pick<KnowledgeResource, "projectId" | "departmentId">,
): Owner =>
  resource.projectId
    ? { kind: "project", id: resource.projectId }
    : resource.departmentId
      ? { kind: "department", id: resource.departmentId }
      : { kind: "organization" };

/** `organization`, `department:<id>`, `project:<id>`: an owner in a URL. */
export const ownerValue = (owner: Owner) =>
  owner.kind === "organization" ? "organization" : `${owner.kind}:${owner.id}`;

// --- What needs attention ---

/** The longest a version waits for review before it's flagged. */
export const REVIEW_WAIT_DAYS = 7;

/**
 * Why a resource needs someone: not searchable, a review due or overdue,
 * an approval waiting to be published, an expiry. Empty when it's fine.
 * Archived ones never need anything.
 */
/** How close an expiry has to be to need attention. */
export const EXPIRY_WARNING_DAYS = 14;

export function attentionOf(resource: KnowledgeResource, now: Date): string[] {
  if (resource.status === "archived") return [];
  const reasons: string[] = [];
  const indexing = resource.publishedVersion?.indexing;
  if (indexing?.status === "failed") {
    reasons.push("Not searchable: indexing failed");
  } else if (
    indexing?.status === "pending" &&
    resource.publishedAt &&
    now.getTime() - Date.parse(resource.publishedAt) > 60 * 60 * 1000
  ) {
    reasons.push("Still not searchable an hour after publishing");
  }
  if (resource.status === "expired") reasons.push("Expired");
  if (resource.status === "under_review") reasons.push("Its review is due");
  if (
    resource.expiresAt &&
    (resource.status === "active" || resource.status === "under_review")
  ) {
    const days = Math.ceil(
      (Date.parse(resource.expiresAt) - now.getTime()) / DAY,
    );
    if (days <= EXPIRY_WARNING_DAYS)
      reasons.push(`Expires in ${Math.max(days, 0)} days`);
  }
  const open = resource.openVersion;
  if (open?.state === "in_review" && open.submittedAt) {
    const days = Math.floor(
      (now.getTime() - Date.parse(open.submittedAt)) / DAY,
    );
    if (days >= REVIEW_WAIT_DAYS)
      reasons.push(`Waiting ${days} days for review`);
  }
  if (open?.state === "approved") reasons.push("Approved, not published");
  return reasons;
}

// --- The list's filters (`?owner=&team=&type=&status=&steward=&q=&attention=1`) ---

export interface ResourceFilter {
  owner?: string;
  /** A team the knowledge applies to (its scopes). */
  team?: string;
  type?: string;
  status?: string;
  steward?: string;
  q?: string;
  attention?: boolean;
}

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

export function filterFrom(params: Params): ResourceFilter {
  const status = one(params.status);
  const type = one(params.type);
  return {
    owner: one(params.owner),
    team: one(params.team),
    type: KNOWLEDGE_TYPES.some((entry) => entry.value === type)
      ? type
      : undefined,
    status: RESOURCE_STATUSES.some((entry) => entry.value === status)
      ? status
      : undefined,
    steward: one(params.steward),
    q: one(params.q),
    attention: one(params.attention) === "1",
  };
}

/** The resources the filter keeps; archived ones only when asked for. */
export function filterResources(
  resources: KnowledgeResource[],
  filter: ResourceFilter,
  now: Date,
): KnowledgeResource[] {
  const words = (filter.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return resources.filter(
    (resource) =>
      (filter.status
        ? resource.status === filter.status
        : resource.status !== "archived") &&
      (!filter.owner || ownerValue(ownerOf(resource)) === filter.owner) &&
      (!filter.team ||
        resource.scopes.some(
          (s) => s.type === "team" && s.id === filter.team,
        )) &&
      (!filter.type || resource.knowledgeType === filter.type) &&
      (!filter.steward ||
        resource.stewards.some((s) => s.personId === filter.steward)) &&
      words.every((word) => resource.title.toLowerCase().includes(word)) &&
      (!filter.attention || attentionOf(resource, now).length > 0),
  );
}

// --- Totals and the breakdown ---

export function knowledgeTotals(resources: KnowledgeResource[], now: Date) {
  const current = resources.filter((r) => r.status !== "archived");
  return {
    resources: current.length,
    published: current.filter((r) => r.publishedVersion).length,
    inReview: current.filter((r) => r.openVersion?.state === "in_review")
      .length,
    attention: current.filter((r) => attentionOf(r, now).length > 0).length,
  };
}

export interface BreakdownRow {
  key: string;
  label: string;
  /** The list filtered to it. */
  filter: Record<string, string>;
  resources: number;
  published: number;
  attention: number;
}

/**
 * The knowledge per owner (the organization, each department, each
 * project) and per team it applies to: how much, how much is published,
 * how much needs attention. Owners and teams without any are left out.
 */
export function breakdown(
  resources: KnowledgeResource[],
  names: {
    departments: { id: string; name: string }[];
    projects: { id: string; name: string }[];
    teams: { id: string; name: string }[];
  },
  now: Date,
): { owners: BreakdownRow[]; teams: BreakdownRow[] } {
  const current = resources.filter((r) => r.status !== "archived");
  const row = (
    key: string,
    label: string,
    filter: Record<string, string>,
    of: KnowledgeResource[],
  ): BreakdownRow => ({
    key,
    label,
    filter,
    resources: of.length,
    published: of.filter((r) => r.publishedVersion).length,
    attention: of.filter((r) => attentionOf(r, now).length > 0).length,
  });
  const owned = (value: string) =>
    current.filter((r) => ownerValue(ownerOf(r)) === value);
  const owners = [
    row(
      "organization",
      "The organization",
      { owner: "organization" },
      owned("organization"),
    ),
    ...names.departments.map((d) =>
      row(
        `department:${d.id}`,
        d.name,
        { owner: `department:${d.id}` },
        owned(`department:${d.id}`),
      ),
    ),
    ...names.projects.map((p) =>
      row(
        `project:${p.id}`,
        p.name,
        { owner: `project:${p.id}` },
        owned(`project:${p.id}`),
      ),
    ),
  ].filter((entry) => entry.resources > 0);
  const teams = names.teams
    .map((t) =>
      row(
        `team:${t.id}`,
        t.name,
        { team: t.id },
        current.filter((r) =>
          r.scopes.some((s) => s.type === "team" && s.id === t.id),
        ),
      ),
    )
    .filter((entry) => entry.resources > 0);
  return { owners, teams };
}

// --- Reviews ---

export interface QueueEntry {
  resource: KnowledgeResource;
  state: "in_review" | "approved";
  /** Days since it was submitted (in review) or approved. */
  waitingDays: number;
  approvers: string[];
}

/**
 * What waits on people: versions in review, then approved ones not yet
 * published; the longest waiting first. `approvers` are the person IDs who
 * may approve (none: the organization's owners and admins).
 */
export function reviewQueue(
  resources: KnowledgeResource[],
  now: Date,
): QueueEntry[] {
  return resources
    .filter(
      (r) =>
        r.status !== "archived" &&
        (r.openVersion?.state === "in_review" ||
          r.openVersion?.state === "approved"),
    )
    .map((resource) => {
      const open = resource.openVersion!;
      const since =
        (open.state === "approved" ? open.approvedAt : open.submittedAt) ??
        open.updatedAt;
      return {
        resource,
        state: open.state as "in_review" | "approved",
        waitingDays: Math.max(
          0,
          Math.floor((now.getTime() - Date.parse(since)) / DAY),
        ),
        approvers: resource.stewards
          .filter((s) => s.role === "approver")
          .map((s) => s.personId),
      };
    })
    .sort(
      (a, b) =>
        Number(a.state === "approved") - Number(b.state === "approved") ||
        b.waitingDays - a.waitingDays,
    );
}

// --- Forms ---

/** The stewards from the editor's hidden field (JSON rows): each person once per role, at least one owner. */
export function stewardsFrom(
  json: string,
): { stewards: KnowledgeSteward[] } | { error: string } {
  let rows: unknown;
  try {
    rows = JSON.parse(json || "[]");
  } catch {
    return { error: "The stewards couldn't be read. Try again." };
  }
  if (!Array.isArray(rows))
    return { error: "The stewards couldn't be read. Try again." };
  const seen = new Set<string>();
  const stewards: KnowledgeSteward[] = [];
  for (const row of rows as Partial<KnowledgeSteward>[]) {
    const personId = (row?.personId ?? "").trim();
    if (!personId) continue;
    if (!STEWARD_ROLES.some((entry) => entry.value === row?.role))
      return { error: "Choose a role for every steward." };
    const key = `${row.role}:${personId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    stewards.push({ personId, role: row.role as StewardRole });
  }
  if (!stewards.some((steward) => steward.role === "owner"))
    return { error: "Name at least one owner: the person accountable for it." };
  if (stewards.length > 100) return { error: "At most 100 stewards." };
  return { stewards };
}

/** The checked scopes (`scope:<type>:<id>` checkboxes); none is wherever its owner is. */
export function scopesFrom(
  form: Iterable<[string, unknown]>,
): KnowledgeScope[] {
  const scopes: KnowledgeScope[] = [];
  for (const [name, value] of form) {
    if (value !== "on" || !name.startsWith("scope:")) continue;
    const [, type, id] = name.split(":");
    if ((type === "department" || type === "team" || type === "project") && id)
      scopes.push({ type, id });
  }
  return scopes;
}

// --- The record ---

const AUDIT: Record<string, string> = {
  resource_created: "created it",
  resource_updated: "changed its title, description, tags, category or details",
  scopes_changed: "changed where it applies",
  stewards_changed: "changed its stewards",
  resource_archived: "archived it",
  resource_deleted: "deleted it",
  version_created: "started a version",
  version_edited: "edited a draft",
  version_submitted: "submitted a version for review",
  version_withdrawn: "withdrew a version from review",
  version_approved: "approved a version",
  version_rejected: "rejected a version",
  changes_requested: "asked for changes to a version",
  version_published: "published a version",
  version_superseded: "superseded a version",
  review_schedule_changed: "changed its review schedule",
  review_due: "marked it due for review",
  review_confirmed: "confirmed it's still right",
  resource_expired: "marked it expired",
  resource_superseded: "replaced it with another resource",
  relationship_added: "linked it to another resource",
  relationship_removed: "removed a link",
  attachment_added: "attached a file to a draft",
  attachment_removed: "removed a file from a draft",
  reindex_requested: "asked Seshat to index it again",
};

/** Who did it: a person's name, someone, an agent, a service, or Episteme itself. */
export function actorLabel(
  actor: KnowledgeAuditEntry["actor"],
  nameOf: (sub: string) => string | undefined,
): string {
  if (!actor) return "Episteme";
  return (
    nameOf(actor.sub) ??
    (actor.subType === "user"
      ? "Someone"
      : actor.agentId
        ? "An agent"
        : "A service")
  );
}

/** An entry as a sentence, with the version's number when known. */
export function auditSentence(
  entry: Pick<KnowledgeAuditEntry, "action" | "actor" | "versionId" | "reason">,
  nameOf: (sub: string) => string | undefined,
  versionNumber: (versionId: string) => number | undefined,
): string {
  const number = entry.versionId ? versionNumber(entry.versionId) : undefined;
  let what = AUDIT[entry.action] ?? entry.action.replaceAll("_", " ");
  if (number)
    what = what
      .replace("a version", `version ${number}`)
      .replace("a draft", `version ${number}`);
  const reason = entry.reason ? `: ${entry.reason}` : "";
  return `${actorLabel(entry.actor, nameOf)} ${what}${reason}.`;
}

/** A resource's page's tabs (`?tab=`). */
export const RESOURCE_TABS = [
  { key: "overview", label: "Overview" },
  { key: "stewards", label: "Stewards" },
  { key: "scopes", label: "Where it applies" },
  { key: "versions", label: "Versions" },
  { key: "record", label: "Record" },
] as const;
