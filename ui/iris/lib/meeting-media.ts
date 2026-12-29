/**
 * Pure helpers for a meeting's notes bots, recordings, transcripts and
 * attendance (Synaxis, `../../docs/synaxis.md`, step 2), and the
 * organization's Recall.ai connection (Proxenos).
 */
import type { components as Proxenos } from "./api/generated/proxenos-api";
import type { components } from "./api/generated/synaxis-api";
import type { Channel, MeetingScope, Participant, Retention } from "./meetings";
import { meetingPath } from "./meetings";

type Schemas = components["schemas"];
export type Bot = Schemas["Bot"];
export type BotStatus = Schemas["BotStatus"];
export type BotCapability = Schemas["BotCapability"];
export type BotFailureReason = Schemas["BotFailureReason"];
export type Recording = Schemas["Recording"];
export type Transcript = Schemas["Transcript"];
export type Speaker = Schemas["Speaker"];
export type Segment = Schemas["Segment"];
export type Attendance = Schemas["Attendance"];
export type RecallRegion = Proxenos["schemas"]["RecallRegion"];
export type RecallConnectionRequest =
  Proxenos["schemas"]["RecallConnectionRequest"];

const BOT_STATUS: Record<BotStatus, string> = {
  requested: "Waiting to be sent",
  dispatching: "Being sent",
  joining: "Joining the call",
  waiting_room: "In the waiting room",
  in_call: "In the call",
  left: "Left",
  failed: "Failed",
  cancelled: "Called back",
};
export const botStatusLabel = (status: BotStatus) => BOT_STATUS[status];

/** Whether a bot is still on its way, or in the call: one per call at a time. */
export const isBotActive = (status: BotStatus) =>
  !["left", "failed", "cancelled"].includes(status);

const FAILURE: Record<BotFailureReason, string> = {
  not_admitted: "Nobody let it in from the waiting room.",
  meeting_not_found: "The call's link didn't lead to a meeting.",
  provider_refused: "Recall.ai refused to send it.",
  provider_unavailable: "Recall.ai couldn't be reached.",
  timeout: "It didn't get into the call in time.",
  removed: "Someone removed it from the call.",
};
export const botFailureText = (failure: Bot["failure"]) =>
  failure ? FAILURE[failure.reason] : null;

export const CAPABILITIES: { value: BotCapability; label: string }[] = [
  { value: "transcribe", label: "Transcribe" },
  { value: "record_audio", label: "Record audio" },
  { value: "record_video", label: "Record video" },
  { value: "live_transcript", label: "Live transcript" },
];
const CAPABILITY_LABEL = Object.fromEntries(
  CAPABILITIES.map(({ value, label }) => [value, label]),
) as Record<BotCapability, string>;

export const capabilitiesLabel = (capabilities: BotCapability[]) =>
  CAPABILITIES.filter(({ value }) => capabilities.includes(value))
    .map(({ value }) => CAPABILITY_LABEL[value])
    .join(", ");

/** What a meeting that may keep this much lets its bot do (Synaxis's rule). */
export function capabilitiesAllowed(retention: Retention): BotCapability[] {
  switch (retention) {
    case "video":
      return ["transcribe", "record_audio", "record_video", "live_transcript"];
    case "audio":
      return ["transcribe", "record_audio", "live_transcript"];
    case "transcript":
      return ["transcribe", "live_transcript"];
  }
}

/**
 * The calls a notes bot can be sent into: the meeting's outside calls not
 * ended, without an active bot of their own.
 */
export function callsForBots<
  C extends Pick<Channel, "id" | "medium" | "status">,
>(channels: C[], bots: Pick<Bot, "channelId" | "status">[]): C[] {
  const busy = new Set(
    bots.filter((bot) => isBotActive(bot.status)).map((bot) => bot.channelId),
  );
  return channels.filter(
    (channel) =>
      channel.medium === "external_call" &&
      channel.status !== "ended" &&
      !busy.has(channel.id),
  );
}

/** A bot request from its form: the call, and the capabilities checked (all allowed when none). */
export function botRequestOf(
  form: Record<string, string>,
  checked: string[],
  retention: Retention,
):
  | { request: { channelId: string; capabilities?: BotCapability[] } }
  | { error: string } {
  const allowed = capabilitiesAllowed(retention);
  const channelId = form.channelId?.trim();
  if (!channelId) return { error: "Choose the call it joins." };
  const capabilities = allowed.filter((value) => checked.includes(value));
  if (checked.some((value) => !allowed.includes(value as BotCapability))) {
    return { error: "The meeting may not keep that much." };
  }
  if (capabilities.length && !capabilities.includes("transcribe")) {
    return { error: "A notes bot always transcribes." };
  }
  return {
    request: capabilities.length ? { channelId, capabilities } : { channelId },
  };
}

const RECORDING_STATUS: Record<Recording["status"], string> = {
  processing: "Being kept",
  available: "Available",
  failed: "Couldn't be kept",
  deleted: "Deleted",
};
export const recordingStatusLabel = (status: Recording["status"]) =>
  RECORDING_STATUS[status];

const TRANSCRIPT_STATUS: Record<Transcript["status"], string> = {
  processing: "Being written",
  final: "Final",
  failed: "Failed",
};
export const transcriptStatusLabel = (status: Transcript["status"]) =>
  TRANSCRIPT_STATUS[status];

export type LiveSegments = Schemas["LiveSegments"];

/** The window event `LiveMeeting` passes a stream's `segments` events on as. */
export const LIVE_SEGMENTS_EVENT = "iris:live-segments";

/**
 * A live transcript's segments with a delivery's added: each ordinal once
 * (a reconnect may bring some again), in order, the last `keep` only.
 */
export function withLiveSegments(
  segments: Segment[],
  items: Segment[],
  keep = 200,
): Segment[] {
  const byOrdinal = new Map(segments.map((s) => [s.ordinal, s]));
  for (const item of items) byOrdinal.set(item.ordinal, item);
  return [...byOrdinal.values()]
    .sort((a, b) => a.ordinal - b.ordinal)
    .slice(-keep);
}

/** `1:02:03` or `2:03`, from milliseconds into the call. */
export function offsetLabel(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/**
 * Who each speaker is, by key: the participant it's mapped to, else the
 * name the provider heard (marked as unconfirmed).
 */
export function speakerNames(
  speakers: Pick<Speaker, "speakerKey" | "label" | "participantId">[],
  participants: Pick<Participant, "id" | "displayName">[],
): Map<string, { name: string; confirmed: boolean }> {
  const byId = new Map(participants.map((p) => [p.id, p.displayName]));
  return new Map(
    speakers.map((speaker) => {
      const mapped = speaker.participantId
        ? byId.get(speaker.participantId)
        : undefined;
      return [
        speaker.speakerKey,
        mapped
          ? { name: mapped, confirmed: true }
          : { name: speaker.label || "Someone", confirmed: false },
      ];
    }),
  );
}

/** How a speaker's mapping came about, in words. */
export function mappingNote(
  speaker: Pick<
    Speaker,
    "participantId" | "mappedBy" | "suggestedParticipantId"
  >,
  participants: Pick<Participant, "id" | "displayName">[],
): string | null {
  if (speaker.participantId) {
    return speaker.mappedBy === "identity"
      ? "Matched by their email address"
      : "Mapped by hand";
  }
  const suggested = participants.find(
    (p) => p.id === speaker.suggestedParticipantId,
  );
  return suggested ? `Perhaps ${suggested.displayName} (same name)` : null;
}

/** A transcript's page, in its meeting's scope. */
export const transcriptPath = (
  meeting: MeetingScope & { id: string },
  transcriptId: string,
) => `${meetingPath(meeting)}/transcripts/${transcriptId}`;

/** Iris's routes that download a meeting's media (the organization's, whatever the scope). */
export const recordingDownloadHref = (
  organizationId: string,
  meetingId: string,
  recordingId: string,
) =>
  `/orgs/${organizationId}/meetings/${meetingId}/recordings/${recordingId}/download`;

export const transcriptDownloadHref = (
  organizationId: string,
  meetingId: string,
  transcriptId: string,
  format: "markdown" | "json",
) =>
  `/orgs/${organizationId}/meetings/${meetingId}/transcripts/${transcriptId}/download?format=${format}`;

export const RECALL_REGIONS: { value: RecallRegion; label: string }[] = [
  { value: "us-east-1", label: "US East (us-east-1)" },
  { value: "us-west-2", label: "US West (us-west-2)" },
  { value: "eu-central-1", label: "EU Central (eu-central-1)" },
  { value: "ap-northeast-1", label: "Asia Pacific (ap-northeast-1)" },
];

/** The Recall.ai connection's request from its form. */
export function recallConnectionOf(
  form: Record<string, string>,
): { request: RecallConnectionRequest } | { error: string } {
  const region = RECALL_REGIONS.find(({ value }) => value === form.region);
  if (!region) return { error: "Choose the region of the Recall.ai account." };
  const apiKey = form.apiKey?.trim() ?? "";
  const webhookSecret = form.webhookSecret?.trim() ?? "";
  if (apiKey.length < 8) return { error: "Paste the Recall.ai API key." };
  if (!webhookSecret.startsWith("whsec_")) {
    return {
      error:
        "Paste the webhook signing secret from Recall.ai's dashboard (it starts with whsec_).",
    };
  }
  return { request: { region: region.value, apiKey, webhookSecret } };
}

/** The `?after=` of a transcript's page: an ordinal, or null for the start. */
export function afterOf(value: string | string[] | undefined): number | null {
  const text = Array.isArray(value) ? value[0] : value;
  if (!text || !/^\d+$/.test(text)) return null;
  const after = Number(text);
  return Number.isSafeInteger(after) ? after : null;
}
