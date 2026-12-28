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
