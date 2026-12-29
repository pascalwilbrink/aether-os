import "server-only";

import { config } from "../config";
import type { components } from "./generated/synaxis-api";
import { call } from "./http";

/** Synaxis types, generated from ../contracts/synaxis.openapi.yaml. */
export type SynaxisSchemas = components["schemas"];
export type Meeting = SynaxisSchemas["Meeting"];
export type MeetingPage = SynaxisSchemas["MeetingPage"];
export type MeetingRequest = SynaxisSchemas["MeetingRequest"];
export type MeetingUpdate = SynaxisSchemas["MeetingUpdate"];
export type MeetingStatus = SynaxisSchemas["MeetingStatus"];
export type MeetingAction =
  SynaxisSchemas["MeetingTransitionRequest"]["action"];
export type ParticipantRequest = SynaxisSchemas["ParticipantRequest"];
export type ParticipantUpdate = SynaxisSchemas["ParticipantUpdate"];
export type ChannelRequest = SynaxisSchemas["ChannelRequest"];
export type MeetingSettings = SynaxisSchemas["MeetingSettings"];
export type RoomJoin = SynaxisSchemas["RoomJoin"];
export type MeetingSettingsRequest = SynaxisSchemas["MeetingSettingsRequest"];

const synaxis = <T>(
  path: string,
  token: string,
  init?: Parameters<typeof call>[3],
) => call<T>(config.synaxisUrl, path, token, init);

const meetingsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/meetings`;
const meetingOf = (organizationId: string, meetingId: string) =>
  `${meetingsOf(organizationId)}/${meetingId}`;
const ifMatch = (version: number) => ({ "if-match": `"${version}"` });

// --- Meetings (`meeting:*` in a project; `org:meeting:*` outside any) ---

/**
 * A project's meetings, or the organization's own when `projectId` is null:
 * soonest first (the first 100), optionally of one status, or from a time on.
 */
export const listMeetings = (
  token: string,
  organizationId: string,
  projectId: string | null,
  filter: { status?: MeetingStatus; from?: string } = {},
) => {
  const query = new URLSearchParams({ limit: "100" });
  if (projectId) query.set("projectId", projectId);
  if (filter.status) query.set("status", filter.status);
  if (filter.from) query.set("from", filter.from);
  return synaxis<MeetingPage>(`${meetingsOf(organizationId)}?${query}`, token);
};

export const getMeeting = (
  token: string,
  organizationId: string,
  meetingId: string,
) => synaxis<Meeting>(meetingOf(organizationId, meetingId), token);

export const createMeeting = (
  token: string,
  organizationId: string,
  body: MeetingRequest,
  idempotencyKey: string,
) =>
  synaxis<Meeting>(meetingsOf(organizationId), token, {
    method: "POST",
    body,
    headers: { "idempotency-key": idempotencyKey },
  });

export const updateMeeting = (
  token: string,
  organizationId: string,
  meetingId: string,
  version: number,
  body: MeetingUpdate,
) =>
  synaxis<Meeting>(meetingOf(organizationId, meetingId), token, {
    method: "PUT",
    body,
    headers: ifMatch(version),
  });

export const transitionMeeting = (
  token: string,
  organizationId: string,
  meetingId: string,
  version: number,
  action: MeetingAction,
) =>
  synaxis<Meeting>(
    `${meetingOf(organizationId, meetingId)}/transitions`,
    token,
    {
      method: "POST",
      body: { action },
      headers: ifMatch(version),
    },
  );

export const addMeetingParticipant = (
  token: string,
  organizationId: string,
  meetingId: string,
  version: number,
  body: ParticipantRequest,
) =>
  synaxis<Meeting>(
    `${meetingOf(organizationId, meetingId)}/participants`,
    token,
    {
      method: "POST",
      body,
      headers: ifMatch(version),
    },
  );

export const updateMeetingParticipant = (
  token: string,
  organizationId: string,
  meetingId: string,
  participantId: string,
  version: number,
  body: ParticipantUpdate,
) =>
  synaxis<Meeting>(
    `${meetingOf(organizationId, meetingId)}/participants/${participantId}`,
    token,
    { method: "PUT", body, headers: ifMatch(version) },
  );

export const removeMeetingParticipant = (
  token: string,
  organizationId: string,
  meetingId: string,
  participantId: string,
  version: number,
) =>
  synaxis<Meeting>(
    `${meetingOf(organizationId, meetingId)}/participants/${participantId}`,
    token,
    { method: "DELETE", headers: ifMatch(version) },
  );

export const addMeetingChannel = (
  token: string,
  organizationId: string,
  meetingId: string,
  version: number,
  body: ChannelRequest,
) =>
  synaxis<Meeting>(`${meetingOf(organizationId, meetingId)}/channels`, token, {
    method: "POST",
    body,
    headers: ifMatch(version),
  });

export const removeMeetingChannel = (
  token: string,
  organizationId: string,
  meetingId: string,
  channelId: string,
  version: number,
) =>
  synaxis<Meeting>(
    `${meetingOf(organizationId, meetingId)}/channels/${channelId}`,
    token,
    { method: "DELETE", headers: ifMatch(version) },
  );

/** A join token for the caller's participant in one of the meeting's rooms (LiveKit). */
export const joinMeetingRoom = (
  token: string,
  organizationId: string,
  meetingId: string,
  channelId: string,
) =>
  synaxis<RoomJoin>(
    `${meetingOf(organizationId, meetingId)}/channels/${channelId}/join`,
    token,
    { method: "POST" },
  );

/** The meeting's stream of changes (server-sent events), for Iris's route handler to pass on. */
export const meetingStreamUrl = (organizationId: string, meetingId: string) =>
  new URL(`${meetingOf(organizationId, meetingId)}/stream`, config.synaxisUrl);

// --- The organization's meeting settings (read by anyone, changed with `org:meeting:settings`) ---

const settingsOf = (organizationId: string) =>
  `/v1/organizations/${organizationId}/meeting-settings`;

export const getMeetingSettings = (token: string, organizationId: string) =>
  synaxis<MeetingSettings>(settingsOf(organizationId), token);

export const updateMeetingSettings = (
  token: string,
  organizationId: string,
  version: number,
  body: MeetingSettingsRequest,
) =>
  synaxis<MeetingSettings>(settingsOf(organizationId), token, {
    method: "PUT",
    body,
    headers: ifMatch(version),
  });

// --- Notes bots, recordings, transcripts and attendance (step 2) ---

export type Bot = SynaxisSchemas["Bot"];
export type BotRequest = SynaxisSchemas["BotRequest"];
export type Recording = SynaxisSchemas["Recording"];
export type Transcript = SynaxisSchemas["Transcript"];
export type SegmentPage = SynaxisSchemas["SegmentPage"];
export type AttendancePage = SynaxisSchemas["AttendancePage"];
export type DownloadLink = SynaxisSchemas["DownloadLink"];

/** Sends a notes bot into one of the meeting's calls; the key makes a resubmission the same bot. */
export const sendMeetingBot = (
  token: string,
  organizationId: string,
  meetingId: string,
  body: BotRequest,
  idempotencyKey: string,
) =>
  synaxis<Bot>(`${meetingOf(organizationId, meetingId)}/bots`, token, {
    method: "POST",
    body,
    headers: { "idempotency-key": idempotencyKey },
  });

export const leaveMeetingBot = (
  token: string,
  organizationId: string,
  meetingId: string,
  botId: string,
) =>
  synaxis<Bot>(
    `${meetingOf(organizationId, meetingId)}/bots/${botId}/leave`,
    token,
    { method: "POST" },
  );

export const listMeetingRecordings = (
  token: string,
  organizationId: string,
  meetingId: string,
) =>
  synaxis<{ items: Recording[] }>(
    `${meetingOf(organizationId, meetingId)}/recordings`,
    token,
  );

export const deleteMeetingRecording = (
  token: string,
  organizationId: string,
  meetingId: string,
  recordingId: string,
) =>
  synaxis<Recording>(
    `${meetingOf(organizationId, meetingId)}/recordings/${recordingId}`,
    token,
    { method: "DELETE" },
  );

/** A fresh signed link to an available recording (Loculus's), never stored. */
export const meetingRecordingDownload = (
  token: string,
  organizationId: string,
  meetingId: string,
  recordingId: string,
) =>
  synaxis<DownloadLink>(
    `${meetingOf(organizationId, meetingId)}/recordings/${recordingId}/download`,
    token,
  );

export const listMeetingTranscripts = (
  token: string,
  organizationId: string,
  meetingId: string,
) =>
  synaxis<{ items: Transcript[] }>(
    `${meetingOf(organizationId, meetingId)}/transcripts`,
    token,
  );

export const getMeetingTranscript = (
  token: string,
  organizationId: string,
  meetingId: string,
  transcriptId: string,
) =>
  synaxis<Transcript>(
    `${meetingOf(organizationId, meetingId)}/transcripts/${transcriptId}`,
    token,
  );

/** A transcript's segments in order, after an ordinal (from the start without one). */
export const listTranscriptSegments = (
  token: string,
  organizationId: string,
  meetingId: string,
  transcriptId: string,
  after: number | null,
  limit = 500,
) => {
  const query = new URLSearchParams({ limit: String(limit) });
  if (after !== null) query.set("after", String(after));
  return synaxis<SegmentPage>(
    `${meetingOf(organizationId, meetingId)}/transcripts/${transcriptId}/segments?${query}`,
    token,
  );
};

/** Maps a transcript's speaker to one of the meeting's participants, or unmaps it. */
export const mapTranscriptSpeaker = (
  token: string,
  organizationId: string,
  meetingId: string,
  transcriptId: string,
  speakerKey: string,
  participantId: string | null,
) =>
  synaxis<Transcript>(
    `${meetingOf(organizationId, meetingId)}/transcripts/${transcriptId}/speakers/${encodeURIComponent(speakerKey)}`,
    token,
    { method: "PUT", body: { participantId } },
  );

/** The whole transcript as a file, for Iris's download route to pass on. */
export const meetingTranscriptDownloadUrl = (
  organizationId: string,
  meetingId: string,
  transcriptId: string,
  format: "markdown" | "json",
) =>
  new URL(
    `${meetingOf(organizationId, meetingId)}/transcripts/${transcriptId}/download?format=${format}`,
    config.synaxisUrl,
  );

/** Who joined and left the meeting's calls, oldest first (the first 100). */
export const listMeetingAttendance = (
  token: string,
  organizationId: string,
  meetingId: string,
) =>
  synaxis<AttendancePage>(
    `${meetingOf(organizationId, meetingId)}/attendance?limit=100`,
    token,
  );
