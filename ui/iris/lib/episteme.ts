import type { components } from "./api/generated/episteme-api";

type Schemas = components["schemas"];
export type KnowledgeType = Schemas["KnowledgeType"];
export type ResourceStatus = Schemas["KnowledgeResourceStatus"];
export type VersionState = Schemas["KnowledgeVersionState"];
export type StewardRole = Schemas["KnowledgeStewardRole"];
export type Steward = Schemas["KnowledgeSteward"];
export type Scope = Schemas["KnowledgeScope"];
export type ScopeType = Schemas["KnowledgeScopeType"];
export type CreateResourceRequest = Schemas["KnowledgeResourceCreateRequest"];
export type AuditEntry = Schemas["KnowledgeAuditEntry"];
export type ReviewState = Schemas["KnowledgeReviewState"];
type Resource = Schemas["KnowledgeResourceResponse"];
export type ConceptFields = Schemas["ConceptFields"];
export type MetadataField = Schemas["KnowledgeMetadataField"];
export type Metadata = Schemas["KnowledgeMetadata"];
export type Category = Schemas["KnowledgeCategory"];

/** A form's fields, as text (`valuesOf`). */
export type Fields = Record<string, string | undefined>;

const value = (fields: Fields, name: string) => (fields[name] ?? "").trim();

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
  { value: "concept", label: "Concept (a term of the vocabulary)" },
];

export const knowledgeTypeLabel = (type: KnowledgeType) =>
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

const statusOf = (status: ResourceStatus) =>
  RESOURCE_STATUSES.find((entry) => entry.value === status) ?? {
    label: status,
    classes: NEUTRAL,
  };
export const resourceStatusLabel = (status: ResourceStatus) =>
  statusOf(status).label;
export const resourceStatusClasses = (status: ResourceStatus) =>
  statusOf(status).classes;

const VERSION_STATES: Record<VersionState, { label: string; classes: string }> =
  {
    draft: { label: "Draft", classes: NEUTRAL },
    in_review: { label: "In review", classes: BLUE },
    approved: { label: "Approved", classes: AMBER },
    rejected: { label: "Rejected", classes: RED },
    published: { label: "Published", classes: GREEN },
    superseded: { label: "Superseded", classes: NEUTRAL },
  };

export const versionStateLabel = (state: VersionState) =>
  VERSION_STATES[state].label;
export const versionStateClasses = (state: VersionState) =>
  VERSION_STATES[state].classes;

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

export const stewardRoleLabel = (role: StewardRole) =>
  STEWARD_ROLES.find((entry) => entry.value === role)?.label ?? role;

const REVIEW_STATES: Record<ReviewState, string> = {
  open: "Waiting for a decision",
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes requested",
  withdrawn: "Withdrawn",
};
export const reviewStateLabel = (state: ReviewState) => REVIEW_STATES[state];

// --- Owners and the list's filter ---

/** Who owns a resource: the organization, or one of its projects or departments. */
export type Owner =
  | { kind: "organization" }
  | { kind: "project"; id: string }
  | { kind: "department"; id: string };

export const ownerOf = (
  resource: Pick<Resource, "projectId" | "departmentId">,
): Owner =>
  resource.projectId
    ? { kind: "project", id: resource.projectId }
    : resource.departmentId
      ? { kind: "department", id: resource.departmentId }
      : { kind: "organization" };

/** An owner as a form or URL value: `organization`, `project:<id>`, `department:<id>`. */
export const ownerValue = (owner: Owner) =>
  owner.kind === "organization" ? "organization" : `${owner.kind}:${owner.id}`;

/** An owner from its value; null for anything else. */
export function parseOwner(text: string | undefined): Owner | null {
  if (text === "organization") return { kind: "organization" };
  const match = (text ?? "").match(/^(project|department):([0-9a-f-]{36})$/i);
  if (!match) return null;
  return { kind: match[1] as "project" | "department", id: match[2] };
}

/** The list's query for an owner chosen as `?owner=` (`organization`, `project:<id>`, `department:<id>`). */
export function ownerFilter(text: string | undefined): {
  owner?: "organization";
  projectId?: string;
  departmentId?: string;
} {
  const owner = parseOwner(text);
  if (!owner) return {};
  if (owner.kind === "organization") return { owner: "organization" };
  return owner.kind === "project"
    ? { projectId: owner.id }
    : { departmentId: owner.id };
}

// --- Forms ---

const TAG = /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/;

/** Tags from a comma- or space-separated line: lowercased, without repeats, at most 20. */
export function tagsFromText(
  text: string | undefined,
): { tags: string[] } | { error: string } {
  const tags = [
    ...new Set(
      (text ?? "")
        .split(/[\s,]+/)
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const invalid = tags.find((tag) => !TAG.test(tag) || tag.length > 50);
  if (invalid)
    return {
      error: `"${invalid}" isn't a tag: letters, digits and hyphens (e.g. incident-response).`,
    };
  if (tags.length > 20) return { error: "At most 20 tags." };
  return { tags };
}

/** The stewards editor's rows from its hidden field (`stewards`, JSON), each person once per role. */
export function stewardsFromForm(
  fields: Fields,
): { stewards: Steward[] } | { error: string } {
  let rows: unknown;
  try {
    rows = JSON.parse(value(fields, "stewards") || "[]");
  } catch {
    return { error: "The stewards couldn't be read. Try again." };
  }
  if (!Array.isArray(rows)) return { error: "The stewards couldn't be read." };
  const seen = new Set<string>();
  const stewards: Steward[] = [];
  for (const row of rows as Partial<Steward>[]) {
    const personId = (row?.personId ?? "").trim();
    const role = row?.role;
    if (!personId) continue;
    if (!STEWARD_ROLES.some((entry) => entry.value === role))
      return { error: "Choose a role for every steward." };
    const key = `${role}:${personId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    stewards.push({ personId, role: role as StewardRole });
  }
  if (!stewards.some((steward) => steward.role === "owner"))
    return { error: "Name at least one owner: the person accountable for it." };
  if (stewards.length > 100) return { error: "At most 100 stewards." };
  return { stewards };
}

/** The checked scopes (`scope:<type>:<id>` checkboxes); none means the whole organization. */
export function scopesFromForm(fields: Fields): Scope[] {
  return Object.entries(fields)
    .filter(([name, checked]) => name.startsWith("scope:") && checked === "on")
    .map(([name]) => {
      const [, type, id] = name.split(":");
      return { type: type as ScopeType, id };
    })
    .filter(
      (scope) =>
        ["department", "team", "project"].includes(scope.type) && scope.id,
    );
}

/** The scopes as the form's checkboxes. */
export const scopeFieldsOf = (scopes: Scope[]): Record<string, string> =>
  Object.fromEntries(
    scopes.map((scope) => [`scope:${scope.type}:${scope.id}`, "on"]),
  );

/** A new resource's request from its form, or what's wrong. */
export function resourceFromForm(
  fields: Fields,
): { request: CreateResourceRequest } | { error: string } {
  const knowledgeType = value(fields, "knowledgeType") as KnowledgeType;
  if (!KNOWLEDGE_TYPES.some((entry) => entry.value === knowledgeType))
    return { error: "Choose what kind of knowledge it is." };
  let conceptFields: ConceptFields | null = null;
  if (knowledgeType === "concept") {
    const concept = conceptFieldsFromForm(fields);
    if ("error" in concept) return concept;
    conceptFields = concept.fields;
  }
  const title = conceptFields?.prefLabel ?? value(fields, "title");
  if (!title) return { error: "Give it a title." };
  if (title.length > 200)
    return { error: "The title is at most 200 characters." };
  const owner = parseOwner(value(fields, "owner") || "organization");
  if (!owner) return { error: "Choose who owns it." };
  const tags = tagsFromText(fields.tags);
  if ("error" in tags) return tags;
  const stewards = stewardsFromForm(fields);
  if ("error" in stewards) return stewards;
  const content = fields.content ?? "";
  if (!conceptFields && !content.trim())
    return { error: "Write its content (Markdown)." };
  const description = value(fields, "description");
  const changeSummary = value(fields, "changeSummary");
  const categoryId = value(fields, "categoryId");
  return {
    request: {
      ...(categoryId ? { categoryId } : {}),
      knowledgeType,
      title,
      description: description || null,
      tags: tags.tags,
      scopes: scopesFromForm(fields),
      stewards: stewards.stewards,
      content,
      ...(conceptFields ? { fields: conceptFields } : {}),
      changeSummary: changeSummary || null,
      ...(owner.kind === "project" ? { projectId: owner.id } : {}),
      ...(owner.kind === "department" ? { departmentId: owner.id } : {}),
    },
  };
}

// --- Concepts ---

const lines = (text: string | undefined) => [
  ...new Set(
    (text ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  ),
];

const COUNTEREXAMPLE = /^not:\s*/i;

/** The checked concepts of a `<prefix>:<id>` checkbox group. */
const checkedIds = (fields: Fields, prefix: string) =>
  Object.entries(fields)
    .filter(
      ([name, checked]) => name.startsWith(`${prefix}:`) && checked === "on",
    )
    .map(([name]) => name.slice(prefix.length + 1))
    .filter(Boolean);

/**
 * A concept version's fields from its form: labels one per line, examples one
 * per line (`Not: …` for a counterexample), broader and related concepts as
 * `broader:<id>` / `related:<id>` checkboxes, external matches one IRI per line.
 */
export function conceptFieldsFromForm(
  fields: Fields,
): { fields: ConceptFields } | { error: string } {
  const prefLabel = value(fields, "prefLabel");
  if (!prefLabel)
    return { error: "Write the term, as the organization writes it." };
  const definition = value(fields, "definition");
  if (!definition) return { error: "Define it in one to three sentences." };
  if (definition.length > 1000)
    return { error: "The definition is at most 1,000 characters." };
  const altLabels = lines(fields.altLabels);
  const hiddenLabels = lines(fields.hiddenLabels);
  const labels = [prefLabel, ...altLabels, ...hiddenLabels];
  if (labels.some((label) => label.length > 200))
    return { error: "A label is at most 200 characters." };
  if (altLabels.length > 30 || hiddenLabels.length > 30)
    return { error: "At most 30 other labels and 30 hidden ones." };
  const examples = lines(fields.examples).map((line) =>
    COUNTEREXAMPLE.test(line)
      ? { text: line.replace(COUNTEREXAMPLE, ""), counterexample: true }
      : { text: line, counterexample: false },
  );
  if (examples.length > 10) return { error: "At most 10 examples." };
  if (examples.some((example) => !example.text))
    return { error: "Write the counterexample after “Not:”." };
  const broader = checkedIds(fields, "broader");
  const related = checkedIds(fields, "related").filter(
    (id) => !broader.includes(id),
  );
  if (broader.length > 10) return { error: "At most 10 broader concepts." };
  if (related.length > 20) return { error: "At most 20 related concepts." };
  const exactMatch = lines(fields.exactMatch);
  const closeMatch = lines(fields.closeMatch);
  const notIri = [...exactMatch, ...closeMatch].find((iri) => {
    try {
      return !new URL(iri).protocol;
    } catch {
      return true;
    }
  });
  if (notIri)
    return {
      error: `"${notIri}" isn't an IRI (e.g. https://schema.org/Customer).`,
    };
  return {
    fields: {
      prefLabel,
      altLabels,
      hiddenLabels,
      definition,
      examples,
      broader,
      related,
      exactMatch,
      closeMatch,
      schemaRef: value(fields, "schemaRef") || null,
    },
  };
}

/** A concept's fields as its form's values. */
export function conceptFormValues(
  concept: ConceptFields | null | undefined,
): Record<string, string> {
  if (!concept) return {};
  return {
    prefLabel: concept.prefLabel,
    altLabels: (concept.altLabels ?? []).join("\n"),
    hiddenLabels: (concept.hiddenLabels ?? []).join("\n"),
    definition: concept.definition,
    examples: (concept.examples ?? [])
      .map((example) =>
        example.counterexample ? `Not: ${example.text}` : example.text,
      )
      .join("\n"),
    exactMatch: (concept.exactMatch ?? []).join("\n"),
    closeMatch: (concept.closeMatch ?? []).join("\n"),
    schemaRef: concept.schemaRef ?? "",
    ...Object.fromEntries(
      (concept.broader ?? []).map((id) => [`broader:${id}`, "on"]),
    ),
    ...Object.fromEntries(
      (concept.related ?? []).map((id) => [`related:${id}`, "on"]),
    ),
  };
}

/** How a lookup matched, in words. */
export const conceptMatchLabel = (
  match: "prefLabel" | "altLabel" | "hiddenLabel" | null,
) =>
  match === "prefLabel"
    ? "its term"
    : match === "altLabel"
      ? "another of its labels"
      : match === "hiddenLabel"
        ? "a hidden label"
        : null;

// --- What a version allows ---

export type VersionAction =
  | "edit"
  | "submit"
  | "withdraw"
  | "decide"
  | "publish"
  | "restore";

/**
 * What can be done with a version in its state (Episteme decides who may):
 * a draft is edited and submitted, one in review decided or withdrawn, an
 * approved one published; any other becomes a new draft (restored) when the
 * resource has no open version and isn't archived.
 */
export function versionActions(
  state: VersionState,
  resource: Pick<Resource, "status" | "openVersion">,
): VersionAction[] {
  if (resource.status === "archived") return [];
  switch (state) {
    case "draft":
      return ["edit", "submit"];
    case "in_review":
      return ["decide", "withdraw"];
    case "approved":
      return ["publish"];
    default:
      return resource.openVersion ? [] : ["restore"];
  }
}

// --- The record ---

const AUDIT_SENTENCES: Record<AuditEntry["action"], string> = {
  resource_created: "created it",
  resource_updated: "changed its title, description, tags, category or details",
  scopes_changed: "changed where it applies",
  stewards_changed: "changed its stewards",
  access_changed: "changed who may read it",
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

/** An audit entry as a sentence: who did what (with the version's number when known). */
export function auditSentence(
  entry: Pick<AuditEntry, "action" | "actor" | "versionId">,
  actorName: (sub: string) => string | undefined,
  versionNumber: (versionId: string) => number | undefined,
): string {
  const who = entry.actor
    ? (actorName(entry.actor.sub) ??
      (entry.actor.subType === "user"
        ? "Someone"
        : entry.actor.agentId
          ? "An agent"
          : "A service"))
    : "Episteme";
  const number = entry.versionId ? versionNumber(entry.versionId) : undefined;
  const what = AUDIT_SENTENCES[entry.action] ?? entry.action;
  return `${who} ${number ? what.replace("a version", `version ${number}`).replace("a draft", `version ${number}`) : what}.`;
}

/** Who wrote something, from its actor: a person's name, an agent, a service. */
export function actorLabel(
  actor: { sub: string; subType: string; agentId: string | null } | null,
  actorName: (sub: string) => string | undefined,
): string {
  if (!actor) return "Episteme";
  return (
    actorName(actor.sub) ??
    (actor.subType === "user"
      ? "Someone"
      : actor.agentId
        ? "An agent"
        : "A service")
  );
}

/** A unified diff's lines, each with how to show it. */
export function diffLines(
  diff: string,
): { text: string; kind: "added" | "removed" | "hunk" | "context" }[] {
  return diff
    .split("\n")
    .filter(
      (line) =>
        !line.startsWith("--- ") &&
        !line.startsWith("+++ ") &&
        !line.startsWith("Index: ") &&
        !/^=+$/.test(line),
    )
    .map((text) => ({
      text,
      kind: text.startsWith("@@")
        ? ("hunk" as const)
        : text.startsWith("+")
          ? ("added" as const)
          : text.startsWith("-")
            ? ("removed" as const)
            : ("context" as const),
    }));
}

/** What a new concept's explanation starts from (optional: the definition is the part agents read first). */
export const CONCEPT_STARTER_CONTENT = `Background, rules and edge cases: when the term applies and when it doesn't, and the policies or procedures that use it.
`;

/** What a new resource's first draft starts from. */
export const STARTER_CONTENT = `# Purpose

What this is for, and who it applies to.

# Rules

1. …

# Exceptions

When it doesn't apply, and who decides.
`;

// --- Importing a glossary ---

export type ConceptImportRequest = Schemas["ConceptImportRequest"];

/** At most what Episteme takes (`ConceptImportRequest.content`). */
export const MAX_IMPORT_CHARACTERS = 2_000_000;

/**
 * The import's request from its form: the format, the file's text (pasted,
 * or read from the chosen file by the page), the owner, where the concepts
 * apply, their stewards and tags (`imported` is added by Episteme).
 */
export function conceptImportFromForm(
  fields: Fields,
): { request: ConceptImportRequest } | { error: string } {
  const format = value(fields, "format");
  if (format !== "csv" && format !== "jsonld")
    return { error: "Choose the file's format: CSV or SKOS in JSON-LD." };
  const content = fields.content ?? "";
  if (!content.trim()) return { error: "Choose a file or paste its content." };
  if (content.length > MAX_IMPORT_CHARACTERS)
    return { error: "The file is too large: at most 2,000,000 characters." };
  const owner = parseOwner(value(fields, "owner") || "organization");
  if (!owner) return { error: "Choose who owns the concepts." };
  const tags = tagsFromText(fields.tags);
  if ("error" in tags) return tags;
  if (tags.tags.length > 19)
    return { error: "At most 19 tags (Episteme adds “imported”)." };
  const stewards = stewardsFromForm(fields);
  if ("error" in stewards) return stewards;
  return {
    request: {
      format,
      content,
      scopes: scopesFromForm(fields),
      stewards: stewards.stewards,
      tags: tags.tags,
      ...(owner.kind === "project" ? { projectId: owner.id } : {}),
      ...(owner.kind === "department" ? { departmentId: owner.id } : {}),
    },
  };
}

// --- Governance over time ---

export type RelationshipType = Schemas["KnowledgeRelationshipType"];

/** The links people make (`supersedes` comes from replacing a resource), outgoing and incoming wording. */
export const RELATIONSHIP_TYPES: {
  value: Exclude<RelationshipType, "supersedes">;
  outgoing: string;
  incoming: string;
}[] = [
  { value: "depends_on", outgoing: "Depends on", incoming: "Depended on by" },
  { value: "implements", outgoing: "Implements", incoming: "Implemented by" },
  { value: "part_of", outgoing: "Part of", incoming: "Has part" },
  { value: "derived_from", outgoing: "Derived from", incoming: "Source of" },
  { value: "describes", outgoing: "Describes", incoming: "Described by" },
  { value: "references", outgoing: "References", incoming: "Referenced by" },
  { value: "related_to", outgoing: "Related to", incoming: "Related to" },
];

/** "Depends on", "Replaced by", from this resource's side of the link. */
export function relationshipLabel(
  type: RelationshipType,
  direction: "outgoing" | "incoming",
): string {
  if (type === "supersedes")
    return direction === "outgoing" ? "Replaces" : "Replaced by";
  const known = RELATIONSHIP_TYPES.find((t) => t.value === type);
  return known ? known[direction] : type;
}

/** The review schedule's form: an interval in days and an expiry date, either left empty. */
export function scheduleFromForm(
  fields: Fields,
  now = new Date(),
):
  | {
      request: {
        reviewIntervalDays: number | null;
        expiresAt: string | null;
      };
    }
  | { error: string } {
  const interval = (fields.reviewIntervalDays ?? "").trim();
  let reviewIntervalDays: number | null = null;
  if (interval) {
    const days = Number(interval);
    if (!Number.isInteger(days) || days < 1 || days > 3650)
      return { error: "Review it every 1 to 3,650 days, or leave it empty." };
    reviewIntervalDays = days;
  }
  const date = (fields.expiresAt ?? "").trim();
  let expiresAt: string | null = null;
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      return { error: "Give the expiry as a date." };
    // The end of that day, UTC: it applies through the date given.
    const at = new Date(`${date}T23:59:59.000Z`);
    if (Number.isNaN(at.getTime()))
      return { error: "Give the expiry as a date." };
    if (at <= now) return { error: "The expiry has to be in the future." };
    expiresAt = at.toISOString();
  }
  return { request: { reviewIntervalDays, expiresAt } };
}

/** A timestamp as the date input's value. */
export const dateValue = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

/** A byte count for people: "820 B", "14 KB", "3.2 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// --- Taxonomy: categories and a kind's metadata fields ---

/** A metadata field's input is named `meta:<key>`. */
export const META_PREFIX = "meta:";

/** Categories for a select, parents first, children as "Parent › Child". */
export function categoryChoices(
  categories: Category[],
): { id: string; name: string }[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return categories
    .map((category) => {
      const parent = category.parentId
        ? byId.get(category.parentId)
        : undefined;
      return {
        id: category.id,
        name: parent ? `${parent.name} › ${category.name}` : category.name,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The metadata a form holds for a kind's fields: numbers as numbers, a
 * checkbox as true or false, the rest as text; empty ones left out
 * (Episteme checks required fields, dates, links and choices).
 */
export function metadataFromForm(
  fields: Fields,
  schema: MetadataField[],
): { metadata: Metadata } | { error: string } {
  const metadata: Metadata = {};
  for (const field of schema) {
    const raw = value(fields, `${META_PREFIX}${field.key}`);
    if (field.type === "boolean") {
      metadata[field.key] = raw === "on" || raw === "true";
      continue;
    }
    if (!raw) continue;
    if (field.type === "number") {
      const number = Number(raw);
      if (!Number.isFinite(number))
        return { error: `${field.label} must be a number.` };
      metadata[field.key] = number;
    } else {
      metadata[field.key] = raw;
    }
  }
  return { metadata };
}

/** What a resource's metadata puts in the form, by input name. */
export const metadataStart = (
  metadata: Metadata | undefined,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(metadata ?? {}).map(([key, entry]) => [
      `${META_PREFIX}${key}`,
      String(entry),
    ]),
  );
