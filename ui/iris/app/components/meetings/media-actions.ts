"use server";

import { refresh } from "next/cache";

import { messageOf } from "@/lib/api/messages";
import {
  removeRecallConnection,
  setRecallConnection,
} from "@/lib/api/proxenos";
import {
  deleteMeetingRecording,
  leaveMeetingBot,
  mapTranscriptSpeaker,
  sendMeetingBot,
} from "@/lib/api/synaxis";
import { requireOrganization } from "@/lib/auth/current";
import { valuesOf } from "@/lib/forms";
import { botRequestOf, recallConnectionOf } from "@/lib/meeting-media";
import {
  meetingPath,
  meetingSettingsPath,
  type MeetingScope,
  type Retention,
} from "@/lib/meetings";

import type { FormState } from "@/app/orgs/[organizationId]/projects/[projectId]/actions";

/** A meeting in its scope, for the media's Server Functions. */
export type MeetingMediaRef = MeetingScope & { meetingId: string };

const pathOf = (ref: MeetingMediaRef) =>
  meetingPath({ ...ref, id: ref.meetingId });

const mediaMessageOf = (error: unknown) =>
  messageOf(error, {
    FORBIDDEN:
      "Your role doesn't allow that: meetings need editor or above in a project, member or above outside one.",
    MEETING_CLOSED: "The meeting has ended or was cancelled.",
    MEETING_RETENTION_EXCEEDED:
      "The meeting may not keep that much: change what it may keep first.",
    MEETING_CHANNEL_INVALID: "That call can't have a bot: it may have ended.",
    BOT_ALREADY_ACTIVE: "That call has a notes bot already.",
    MEETING_PROVIDER_NOT_CONNECTED:
      "Recall.ai isn't connected for the organization: its owners and admins connect it in the meeting settings.",
    MEETING_PROVIDER_REFUSED: "Recall.ai refused the bot.",
    MEETING_PROVIDER_UNAVAILABLE: "Recall.ai can't be reached right now.",
    RECORDING_NOT_AVAILABLE: "The recording isn't available.",
    SPEAKER_PARTICIPANT_INVALID:
      "They aren't taking part in this meeting any more.",
  });

/** Sends a notes bot into one of the meeting's calls; the form's key makes a resubmission the same bot. */
export async function sendBotAction(
  ref: MeetingMediaRef & { retention: Retention; idempotencyKey: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  const values = valuesOf(form);
  const checked = form.getAll("capabilities").map(String);
  const parsed = botRequestOf(values, checked, ref.retention);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await sendMeetingBot(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      parsed.request,
      ref.idempotencyKey,
    );
  } catch (error) {
    return { error: mediaMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Calls a bot back: cancelled before it's sent, told to leave once it's in. */
export async function leaveBotAction(
  ref: MeetingMediaRef & { botId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  try {
    await leaveMeetingBot(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.botId,
    );
  } catch (error) {
    return { error: mediaMessageOf(error) };
  }
  refresh();
  return {};
}

/** Deletes a recording's file; the recording stays, deleted. */
export async function deleteRecordingAction(
  ref: MeetingMediaRef & { recordingId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  try {
    await deleteMeetingRecording(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.recordingId,
    );
  } catch (error) {
    return { error: mediaMessageOf(error) };
  }
  refresh();
  return {};
}

/** Maps a transcript's speaker to a participant, or unmaps it (an empty choice). */
export async function mapSpeakerAction(
  ref: MeetingMediaRef & { transcriptId: string; speakerKey: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  const participantId = String(form.get("participantId") ?? "").trim();
  try {
    await mapTranscriptSpeaker(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.transcriptId,
      ref.speakerKey,
      participantId || null,
    );
  } catch (error) {
    return { error: mediaMessageOf(error) };
  }
  refresh();
  return { notice: "Saved." };
}

const recallMessageOf = (error: unknown) =>
  messageOf(error, {
    FORBIDDEN: "Only the organization's owners and admins connect Recall.ai.",
    RECALL_KEY_REFUSED:
      "Recall.ai refused the key: check it, and that the region is the account's.",
    VERSION_MISMATCH: "The connection has changed meanwhile; reload to see it.",
  });

/** Connects Recall.ai, or replaces its key and secret. */
export async function connectRecallAction(
  ref: { organizationId: string; version: number },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    meetingSettingsPath(ref.organizationId),
  );
  const values = valuesOf(form);
  // Never sent back to the browser: a refused form starts without them.
  const kept = { region: values.region ?? "" };
  const parsed = recallConnectionOf(values);
  if ("error" in parsed) return { error: parsed.error, values: kept };
  try {
    await setRecallConnection(
      session.accessToken,
      ref.organizationId,
      ref.version,
      parsed.request,
    );
  } catch (error) {
    return { error: recallMessageOf(error), values: kept };
  }
  refresh();
  return { notice: "Connected." };
}

export async function disconnectRecallAction(ref: {
  organizationId: string;
}): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    meetingSettingsPath(ref.organizationId),
  );
  try {
    await removeRecallConnection(session.accessToken, ref.organizationId);
  } catch (error) {
    return { error: recallMessageOf(error) };
  }
  refresh();
  return {};
}
