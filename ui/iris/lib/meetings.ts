/** Pure helpers for the Meetings pages (Synaxis, `../../synaxis/CLAUDE.md`). */
import type { components } from "./api/generated/synaxis-api";

type Schemas = components["schemas"];
export type Meeting = Schemas["Meeting"];
export type MeetingRequest = Schemas["MeetingRequest"];
export type MeetingUpdate = Schemas["MeetingUpdate"];
export type MeetingStatus = Schemas["MeetingStatus"];
export type MeetingAction = Schemas["MeetingTransitionRequest"]["action"];
export type AgendaItem = Schemas["AgendaItem"];
export type Retention = Schemas["Retention"];
export type Participant = Schemas["Participant"];
export type ParticipantRequest = Schemas["ParticipantRequest"];
export type ParticipantUpdate = Schemas["ParticipantUpdate"];
export type ParticipantRole = Schemas["ParticipantRole"];
export type Channel = Schemas["Channel"];
export type MeetingSettings = Schemas["MeetingSettings"];
export type MeetingSettingsRequest = Schemas["MeetingSettingsRequest"];

/** Where meetings live: a project's, or the organization's own. */
export interface MeetingScope {
  organizationId: string;
  projectId: string | null;
}

/** The Meetings page of a scope. */
export const meetingsPath = ({ organizationId, projectId }: MeetingScope) =>
  projectId
    ? `/orgs/${organizationId}/projects/${projectId}/meetings`
    : `/orgs/${organizationId}/meetings`;

/** A meeting's page, in its own scope. */
export const meetingPath = (
  meeting: Pick<Meeting, "organizationId" | "projectId" | "id">,
) => `${meetingsPath(meeting)}/${meeting.id}`;

/** The organization's meeting settings page. */
export const meetingSettingsPath = (organizationId: string) =>
  `/orgs/${organizationId}/meetings/settings`;

const STATUS: Record<MeetingStatus, { label: string; classes: string }> = {
  scheduled: {
    label: "Scheduled",
    classes: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  },
  live: {
    label: "Live",
    classes:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  },
  ended: {
    label: "Ended",
    classes: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
  cancelled: {
    label: "Cancelled",
    classes: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-500",
  },
};
export const MEETING_STATUSES = Object.keys(STATUS) as MeetingStatus[];
export const meetingStatus = (status: MeetingStatus) => STATUS[status];
export const isMeetingStatus = (value: unknown): value is MeetingStatus =>
  typeof value === "string" && value in STATUS;

/** Whether a meeting still changes (neither ended nor cancelled). */
export const isOpen = (status: MeetingStatus) =>
  status === "scheduled" || status === "live";

const ACTION_LABELS: Record<MeetingAction, string> = {
  start: "Start",
  end: "End",
  cancel: "Cancel",
};
export const meetingActionLabel = (action: MeetingAction) =>
  ACTION_LABELS[action];
export const isMeetingAction = (value: unknown): value is MeetingAction =>
  typeof value === "string" && value in ACTION_LABELS;

/** What a meeting's status allows (Synaxis's `nextStatus`). */
export function meetingActions(status: MeetingStatus): MeetingAction[] {
  switch (status) {
    case "scheduled":
      return ["start", "cancel"];
    case "live":
      return ["end"];
    default:
      return [];
  }
}

export const RETENTIONS: { value: Retention; label: string }[] = [
  { value: "transcript", label: "The transcript" },
  { value: "audio", label: "The transcript and audio" },
  { value: "video", label: "The transcript, audio and video" },
];
export const retentionLabel = (retention: Retention) =>
  RETENTIONS.find((entry) => entry.value === retention)?.label ?? retention;
export const isRetention = (value: unknown): value is Retention =>
  RETENTIONS.some((entry) => entry.value === value);

/** What a meeting may keep, at most the organization's `maxRetention` (each includes the one before). */
export function allowedRetentions(max: Retention) {
  const limit = RETENTIONS.findIndex((entry) => entry.value === max);
  return RETENTIONS.slice(0, limit + 1);
}

export const PARTICIPANT_ROLES: {
  value: Exclude<ParticipantRole, "organizer">;
  label: string;
}[] = [
  { value: "attendee", label: "Attendee" },
  { value: "observer", label: "Observer" },
  { value: "assistant", label: "Assistant" },
  { value: "notetaker", label: "Notetaker" },
];
const ROLE_LABELS: Record<ParticipantRole, string> = {
  organizer: "Organizer",
  attendee: "Attendee",
  observer: "Observer",
  assistant: "Assistant",
  notetaker: "Notetaker",
};
export const participantRoleLabel = (role: ParticipantRole) =>
  ROLE_LABELS[role];

const PARTICIPANT_STATUS: Record<Participant["status"], string> = {
  invited: "Invited",
  accepted: "Accepted",
  declined: "Declined",
  joined: "Joined",
  left: "Left",
  removed: "Removed",
};
export const participantStatusLabel = (status: Participant["status"]) =>
  PARTICIPANT_STATUS[status];

const KIND_LABELS: Record<Participant["kind"], string> = {
  person: "Person",
  guest: "Guest",
  agent: "Agent",
  council: "Council",
};
export const participantKindLabel = (kind: Participant["kind"]) =>
  KIND_LABELS[kind];

/** The participants still in it (removed ones left out), the organizer first. */
export const activeParticipants = (meeting: Pick<Meeting, "participants">) =>
  meeting.participants
    .filter((participant) => participant.status !== "removed")
    .sort(
      (a, b) =>
        Number(b.role === "organizer") - Number(a.role === "organizer") ||
        a.displayName.localeCompare(b.displayName),
    );

const PLATFORMS: Record<string, string> = {
  zoom: "Zoom",
  google_meet: "Google Meet",
  microsoft_teams: "Microsoft Teams",
  other: "Call",
};
/** Where a meeting's conversation with agents is held: its session's page in the project. */
export function conversationPath(
  scope: MeetingScope,
  channel: Pick<Channel, "medium" | "sessionId">,
): string | null {
  return channel.medium === "aether_text" &&
    channel.sessionId &&
    scope.projectId
    ? `/orgs/${scope.organizationId}/projects/${scope.projectId}/sessions/${channel.sessionId}`
    : null;
}

/** A channel in words: "Zoom call", "Conversation with agents" or "Aether-os room". */
export function channelLabel(channel: Pick<Channel, "medium" | "platform">) {
  if (channel.medium === "external_call") {
    return `${PLATFORMS[channel.platform ?? "other"] ?? "Call"}${channel.platform && channel.platform !== "other" ? " call" : ""}`;
  }
  return channel.medium === "aether_room"
    ? "Aether-os room"
    : "Conversation with agents";
}

const CHANNEL_STATUS: Record<Channel["status"], string> = {
  pending: "Not started",
  live: "Live",
  ended: "Ended",
  failed: "Failed",
};
export const channelStatusLabel = (status: Channel["status"]) =>
  CHANNEL_STATUS[status];

// --- Time: the form's local date and time in the meeting's time zone ---

/** Whether `zone` is an IANA time zone this runtime knows. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** How far `zone` is ahead of UTC at `instant`, in milliseconds. */
function offsetAt(instant: number, zone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(instant))
      .map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** A `datetime-local` value read in `zone`, as an ISO instant; null when it isn't one. */
export function instantOf(local: string, zone: string): string | null {
  const match = LOCAL.exec(local.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute] = match.map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // The zone's offset at the instant itself: once from a guess, once more
  // in case the guess fell on the other side of a change.
  let instant = wall - offsetAt(wall, zone);
  instant = wall - offsetAt(instant, zone);
  return Number.isNaN(instant) ? null : new Date(instant).toISOString();
}

/** An instant as a `datetime-local` value in `zone` (for a form). */
export function localOf(iso: string, zone: string): string {
  const instant = Date.parse(iso);
  const wall = new Date(instant + offsetAt(instant, zone));
  return wall.toISOString().slice(0, 16);
}

/** A meeting's schedule in words, in its own time zone: "Tue, 29 Dec 2026, 10:00–11:00 (Europe/Amsterdam)". */
export function scheduleLabel(
  meeting: Pick<Meeting, "scheduledStart" | "scheduledEnd" | "timeZone">,
): string {
  if (!meeting.scheduledStart) return "Not scheduled";
  const timeZone = meeting.timeZone ?? "UTC";
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(meeting.scheduledStart));
  const time = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(iso));
  const end = meeting.scheduledEnd ? `–${time(meeting.scheduledEnd)}` : "";
  return `${day}, ${time(meeting.scheduledStart)}${end} (${timeZone})`;
}

// --- The agenda, one item per line: "Title (15)" with its minutes ---

const AGENDA_LINE = /^(.*?)\s*(?:\((\d{1,3})\s*(?:min(?:utes)?)?\))?$/;

/** The agenda from its lines, keys from the titles (unique), or what's wrong. */
export function agendaOf(
  text: string,
): { agenda: AgendaItem[] } | { error: string } {
  const agenda: AgendaItem[] = [];
  const keys = new Set<string>();
  for (const line of text.split("\n").map((entry) => entry.trim())) {
    if (!line) continue;
    const [, title, minutes] = AGENDA_LINE.exec(line) ?? [];
    if (!title) return { error: `An agenda line needs a title: "${line}".` };
    if (title.length > 200) {
      return { error: "An agenda item's title is at most 200 characters." };
    }
    const base =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 56) || "item";
    let key = base;
    for (let n = 2; keys.has(key); n++) key = `${base}-${n}`;
    keys.add(key);
    const length = minutes ? Number(minutes) : null;
    if (length !== null && (length < 1 || length > 480)) {
      return { error: "An agenda item takes 1 to 480 minutes." };
    }
    agenda.push({ key, title, notes: null, minutes: length });
  }
  if (agenda.length > 30) return { error: "An agenda has at most 30 items." };
  return { agenda };
}

/** The agenda as the form's lines (what `agendaOf` reads back). */
export const agendaText = (agenda: AgendaItem[]) =>
  agenda
    .map((item) =>
      item.minutes ? `${item.title} (${item.minutes})` : item.title,
    )
    .join("\n");

// --- The meeting form ---

type Fields = Record<string, string | undefined>;
const text = (value: string | undefined) => (value ?? "").trim();
const orNull = (value: string | undefined) => text(value) || null;

/** The content shared by a new meeting and a change: title, purpose, schedule, agenda, retention. */
function contentOf(
  fields: Fields,
): { content: MeetingUpdate } | { error: string } {
  const title = text(fields.title);
  if (!title) return { error: "Give the meeting a title." };
  if (title.length > 200)
    return { error: "A title is at most 200 characters." };
  const retention = text(fields.retention) || "transcript";
  if (!isRetention(retention)) return { error: "Choose what may be kept." };
  const timeZone = text(fields.timeZone) || "UTC";
  if (!isTimeZone(timeZone)) return { error: "Choose a time zone." };
  let scheduledStart: string | null = null;
  let scheduledEnd: string | null = null;
  if (text(fields.start)) {
    scheduledStart = instantOf(text(fields.start), timeZone);
    if (!scheduledStart) return { error: "The start isn't a date and time." };
    const minutes = text(fields.minutes);
    if (minutes) {
      const length = Number(minutes);
      if (!Number.isInteger(length) || length < 1 || length > 1440) {
        return { error: "A meeting lasts 1 to 1440 minutes." };
      }
      scheduledEnd = new Date(
        Date.parse(scheduledStart) + length * 60_000,
      ).toISOString();
    }
  } else if (text(fields.minutes)) {
    return { error: "A length needs a start." };
  }
  const agenda = agendaOf(fields.agenda ?? "");
  if ("error" in agenda) return agenda;
  return {
    content: {
      title,
      purpose: orNull(fields.purpose),
      description: orNull(fields.description),
      scheduledStart,
      scheduledEnd,
      timeZone: scheduledStart ? timeZone : null,
      agenda: agenda.agenda,
      retention,
    },
  };
}

/** Whether a call link is one Synaxis takes: `https`, no credentials. */
export function isCallUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * A new meeting from its form, or what's wrong: in a project, or the
 * organization's (perhaps a department's or a team's, `department:<id>` /
 * `team:<id>` in `for`), with a call link when given.
 */
export function newMeetingOf(
  fields: Fields,
  projectId: string | null,
): { request: MeetingRequest } | { error: string } {
  const parsed = contentOf(fields);
  if ("error" in parsed) return parsed;
  const owner = text(fields.for);
  const [kind, id] = owner.split(":");
  const callUrl = text(fields.callUrl);
  if (callUrl && !isCallUrl(callUrl)) {
    return { error: "The call's link must be an https address." };
  }
  return {
    request: {
      ...parsed.content,
      context: [],
      projectId,
      departmentId: !projectId && kind === "department" ? id : null,
      teamId: !projectId && kind === "team" ? id : null,
      channels: callUrl ? [{ medium: "external_call", url: callUrl }] : [],
    },
  };
}

/** A change to a meeting's content from its form (its context kept), or what's wrong. */
export function meetingUpdateOf(
  fields: Fields,
  meeting: Pick<Meeting, "context">,
): { request: MeetingUpdate } | { error: string } {
  const parsed = contentOf(fields);
  if ("error" in parsed) return parsed;
  return { request: { ...parsed.content, context: meeting.context } };
}

/** The edit form's fields from a meeting (what `meetingUpdateOf` reads back). */
export function meetingFieldsOf(meeting: Meeting): Record<string, string> {
  const timeZone = meeting.timeZone ?? "UTC";
  return {
    title: meeting.title,
    purpose: meeting.purpose ?? "",
    description: meeting.description ?? "",
    start: meeting.scheduledStart
      ? localOf(meeting.scheduledStart, timeZone)
      : "",
    minutes:
      meeting.scheduledStart && meeting.scheduledEnd
        ? String(
            Math.round(
              (Date.parse(meeting.scheduledEnd) -
                Date.parse(meeting.scheduledStart)) /
                60_000,
            ),
          )
        : "",
    timeZone,
    agenda: agendaText(meeting.agenda),
    retention: meeting.retention,
  };
}

/**
 * A participant from the add form: `who` is `person:<id>`, `agent:<id>` or
 * `council:<id>` (named from `names`), or `guest` with a name and maybe an
 * address; and a role.
 */
export function participantOf(
  fields: Fields,
  names: ReadonlyMap<string, string>,
): { request: ParticipantRequest } | { error: string } {
  const role = text(fields.role) || "attendee";
  const roleEntry = PARTICIPANT_ROLES.find((entry) => entry.value === role);
  if (!roleEntry) return { error: "Choose a role." };
  const who = text(fields.who);
  if (who === "guest") {
    const displayName = text(fields.guestName);
    if (!displayName) return { error: "A guest needs a name." };
    const email = text(fields.guestEmail);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return { error: "That isn't an email address." };
    }
    return {
      request: {
        kind: "guest",
        displayName,
        email: email || null,
        role: roleEntry.value,
      },
    };
  }
  const [kind, id] = who.split(":");
  if (!id) return { error: "Choose who takes part." };
  switch (kind) {
    case "person":
      return { request: { kind, personId: id, role: roleEntry.value } };
    case "agent":
      return {
        request: {
          kind,
          agentId: id,
          displayName: names.get(who) ?? "Agent",
          role: roleEntry.value,
        },
      };
    case "council":
      return {
        request: {
          kind,
          councilId: id,
          displayName: names.get(who) ?? "Council",
          role: roleEntry.value,
        },
      };
    default:
      return { error: "Choose who takes part." };
  }
}

/** The organization's meeting settings from their form, or what's wrong. */
export function meetingSettingsOf(
  fields: Fields,
): { request: MeetingSettingsRequest } | { error: string } {
  const maxRetention = text(fields.maxRetention);
  if (!isRetention(maxRetention)) return { error: "Choose what may be kept." };
  const botName = text(fields.botName);
  if (!botName) return { error: "Give the notes bot a name." };
  if (botName.length > 100) {
    return { error: "The bot's name is at most 100 characters." };
  }
  return {
    request: {
      maxRetention,
      externalParticipants: fields.externalParticipants === "on",
      botName,
    },
  };
}
