import type { AuditEntry, AuditQuery, AuditServiceName } from "./api/mnemon";

/** The services whose changes the audit log records, with what each holds. */
export const AUDIT_SERVICES: { service: AuditServiceName; label: string }[] = [
  { service: "polis", label: "Polis: organization, people, projects" },
  { service: "agora", label: "Agora: agents, skills, councils" },
  { service: "hephaestus", label: "Hephaestus: tasks, sessions" },
  { service: "ergon", label: "Ergon: work" },
  { service: "kairos", label: "Kairos: automations, workflows" },
  { service: "themis", label: "Themis: policies" },
  { service: "pylon", label: "Pylon: budgets" },
  { service: "kriterion", label: "Kriterion: evaluations" },
  { service: "episteme", label: "Episteme: governed knowledge" },
  { service: "seshat", label: "Seshat: project knowledge" },
  { service: "proxenos", label: "Proxenos: GitHub" },
  { service: "initium", label: "Initium: onboarding" },
  { service: "archeion", label: "Archeion: templates, starter kits" },
  { service: "pistis", label: "Pistis: sign-ins, service accounts, API keys" },
];

const SERVICE_NAMES = new Set<string>(AUDIT_SERVICES.map((s) => s.service));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

type SearchParams = Record<string, string | string[] | undefined>;

/** The filters as the page's URL keeps them (dates as days, in UTC). */
export interface AuditFilters {
  service?: AuditServiceName;
  eventType?: string;
  actor?: string;
  projectId?: string;
  aggregateId?: string;
  from?: string;
  to?: string;
}

const one = (value: string | string[] | undefined) => {
  const text = (Array.isArray(value) ? value[0] : value)?.trim();
  return text ? text : undefined;
};

const validDay = (day: string | undefined) =>
  day && DAY.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`))
    ? day
    : undefined;

/** The filters and cursor in the URL; anything malformed is left out. */
export function auditFiltersFrom(query: SearchParams): {
  filters: AuditFilters;
  cursor: string | null;
} {
  const service = one(query.service);
  const eventType = one(query.eventType);
  const actor = one(query.actor);
  const projectId = one(query.projectId);
  const aggregateId = one(query.aggregateId);
  const filters: AuditFilters = {
    service:
      service && SERVICE_NAMES.has(service)
        ? (service as AuditServiceName)
        : undefined,
    eventType: eventType && eventType.length <= 200 ? eventType : undefined,
    actor: actor && actor.length <= 200 ? actor : undefined,
    projectId: projectId && UUID.test(projectId) ? projectId : undefined,
    aggregateId:
      aggregateId && aggregateId.length <= 200 ? aggregateId : undefined,
    from: validDay(one(query.from)),
    to: validDay(one(query.to)),
  };
  const cursor = one(query.cursor);
  return {
    filters: Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value !== undefined),
    ) as AuditFilters,
    cursor: cursor && cursor.length <= 1024 ? cursor : null,
  };
}

/** What Mnemon is asked: `to` includes its whole day. */
export function auditQuery(filters: AuditFilters): AuditQuery {
  const next = (day: string) => {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString();
  };
  return {
    ...filters,
    from: filters.from
      ? new Date(`${filters.from}T00:00:00Z`).toISOString()
      : undefined,
    to: filters.to ? next(filters.to) : undefined,
  };
}

/** The page's URL for these filters (and a cursor). */
export function auditHref(
  path: string,
  filters: AuditFilters,
  cursor?: string | null,
) {
  const search = new URLSearchParams(
    Object.entries(filters).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    ),
  );
  if (cursor) search.set("cursor", cursor);
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

/** Where splitting the event type reads badly. */
const EVENT_LABELS: Record<string, string> = {
  "api-key.created": "API key created",
  "api-key.revoked": "API key revoked",
  "sign-in.succeeded": "Signed in",
  "sign-in.failed": "Sign-in failed",
};

/** `task.succeeded` → "Task succeeded", `work-item.transitioned` → "Work item transitioned". */
export function eventLabel(eventType: string): string {
  const fixed = EVENT_LABELS[eventType];
  if (fixed) return fixed;
  const words = eventType
    .split(/[.\-_]/)
    .filter(Boolean)
    .join(" ");
  return words ? words[0].toUpperCase() + words.slice(1) : eventType;
}

const capitalize = (text: string) =>
  text ? text[0].toUpperCase() + text.slice(1) : text;

/** Names for subs: people and service accounts. */
export type Names = Map<
  string,
  { name: string; kind: "person" | "service account" }
>;

/** Who did it, in words: a named person or account, a platform service, or the system. */
export function actorLabel(
  actor: AuditEntry["actor"],
  names: Names,
): {
  who: string;
  kind: string;
  onBehalfOf: string | null;
} {
  if (!actor) return { who: "Aether-os", kind: "system", onBehalfOf: null };
  const named = names.get(actor.sub);
  const who =
    named?.name ??
    (actor.type === "service"
      ? capitalize(actor.sub)
      : `${actor.sub.slice(0, 8)}…`);
  const kind =
    actor.type === "user"
      ? "person"
      : actor.type === "service_account"
        ? "service account"
        : "platform service";
  const behalf = actor.actedFor;
  return {
    who,
    kind,
    onBehalfOf: behalf ? (names.get(behalf)?.name ?? capitalize(behalf)) : null,
  };
}

const SIGN_IN_METHODS: Record<string, string> = {
  password: "with a password",
  external: "through an external provider",
  session: "on an earlier sign-in",
};

const SIGN_IN_FAILURES: Record<string, string> = {
  invalid_credentials: "a wrong password",
  user_disabled: "the account is disabled",
};

/**
 * Pistis's sign-ins in words. A failed one has no actor (whoever tried is
 * unknown), so it names the account tried instead of "Aether-os".
 */
function signInDetails(
  entry: AuditEntry,
  names: Names,
): { who?: string; kind?: string; what: string } | null {
  if (entry.service !== "pistis" || !entry.eventType.startsWith("sign-in."))
    return null;
  const payload = entry.payload as Record<string, unknown>;
  const text = (key: string) =>
    typeof payload[key] === "string" ? (payload[key] as string) : null;
  const client = text("clientId");
  const app = client ? ` to ${capitalize(client)}` : "";
  if (entry.eventType === "sign-in.failed") {
    const userId = text("userId");
    const account = userId
      ? (names.get(userId)?.name ?? `${userId.slice(0, 8)}…`)
      : "an account";
    const reason = SIGN_IN_FAILURES[text("reason") ?? ""];
    return {
      who: "Someone",
      kind: "unknown",
      what: `Sign-in failed as ${account}${app}${reason ? `: ${reason}` : ""}`,
    };
  }
  const method = text("method");
  const how =
    method === "external" && text("provider")
      ? `through ${text("provider")}`
      : SIGN_IN_METHODS[method ?? ""];
  return { what: `Signed in${app}${how ? ` ${how}` : ""}` };
}

export interface AuditRow {
  id: string;
  occurredAt: string;
  who: string;
  kind: string;
  onBehalfOf: string | null;
  actorSub: string | null;
  what: string;
  eventType: string;
  service: string;
  project: string | null;
  projectId: string | null;
  aggregateId: string;
  payload: string;
  payloadTruncated: boolean;
}

/** The entries as the page's rows. */
export function auditRows(
  entries: AuditEntry[],
  names: Names,
  projects: Map<string, string>,
): AuditRow[] {
  return entries.map((entry) => {
    const actor = actorLabel(entry.actor, names);
    const signIn = signInDetails(entry, names);
    return {
      id: entry.id,
      occurredAt: entry.occurredAt,
      ...actor,
      ...(signIn?.who
        ? { who: signIn.who, kind: signIn.kind ?? actor.kind }
        : {}),
      actorSub: entry.actor?.sub ?? null,
      what: signIn?.what ?? eventLabel(entry.eventType),
      eventType: entry.eventType,
      service: capitalize(entry.service),
      project: entry.projectId
        ? (projects.get(entry.projectId) ?? "A project")
        : null,
      projectId: entry.projectId,
      aggregateId: entry.aggregateId,
      payload: JSON.stringify(entry.payload, null, 2),
      payloadTruncated: entry.payloadTruncated,
    };
  });
}
