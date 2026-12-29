"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { messageOf } from "@/lib/api/messages";
import {
  addMeetingChannel,
  addMeetingParticipant,
  createMeeting,
  getMeeting,
  joinMeetingRoom,
  removeMeetingChannel,
  removeMeetingParticipant,
  transitionMeeting,
  updateMeeting,
  updateMeetingParticipant,
  updateMeetingSettings,
} from "@/lib/api/synaxis";
import { requireOrganization } from "@/lib/auth/current";
import { valuesOf } from "@/lib/forms";
import {
  isCallUrl,
  isMeetingAction,
  meetingPath,
  meetingSettingsOf,
  meetingSettingsPath,
  meetingsPath,
  meetingUpdateOf,
  newMeetingOf,
  participantOf,
  PARTICIPANT_ROLES,
  type MeetingAction,
  type MeetingScope,
} from "@/lib/meetings";

import type { FormState } from "@/app/orgs/[organizationId]/projects/[projectId]/actions";

/** A meeting in its scope, as its page read it (`version` for `If-Match`). */
export type MeetingRef = MeetingScope & { meetingId: string; version: number };

const pathOf = (ref: Omit<MeetingRef, "version">) =>
  meetingPath({ ...ref, id: ref.meetingId });

const synaxisMessageOf = (error: unknown) =>
  messageOf(error, {
    FORBIDDEN:
      "Your role doesn't allow that: meetings need editor or above in a project, member or above outside one.",
    PROJECT_ARCHIVED: "The project is archived.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    VERSION_MISMATCH: "The meeting has changed meanwhile; reload to see it.",
    MEETING_INVALID_TRANSITION:
      "The meeting has moved on; reload to see where it is.",
    MEETING_CLOSED: "The meeting has ended or was cancelled.",
    MEETING_RETENTION_EXCEEDED:
      "The organization's settings don't allow keeping that much.",
    MEETING_EXTERNAL_NOT_ALLOWED:
      "The organization's settings don't allow guests from outside it.",
    MEETING_PARTICIPANT_INVALID:
      "They can't take part like that: they may be in it already, or it has a council already.",
    MEETING_CHANNEL_INVALID:
      "That call can't be added: it may be there already.",
    MEETING_LIMIT: "The meeting has as many as it may.",
  });

/** Schedules a meeting in the scope, then opens it; the form's key makes a resubmission the same meeting. */
export async function createMeetingAction(
  scope: MeetingScope & { idempotencyKey: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    scope.organizationId,
    meetingsPath(scope),
  );
  const values = valuesOf(form);
  const parsed = newMeetingOf(values, scope.projectId);
  if ("error" in parsed) return { error: parsed.error, values };
  let path: string;
  try {
    path = meetingPath(
      await createMeeting(
        session.accessToken,
        scope.organizationId,
        parsed.request,
        scope.idempotencyKey,
      ),
    );
  } catch (error) {
    return { error: synaxisMessageOf(error), values };
  }
  redirect(path);
}

/** Replaces the meeting's content, if it hasn't changed since the page was read. */
export async function updateMeetingAction(
  ref: MeetingRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  const values = valuesOf(form);
  try {
    const meeting = await getMeeting(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
    );
    const parsed = meetingUpdateOf(values, meeting);
    if ("error" in parsed) return { error: parsed.error, values };
    await updateMeeting(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.version,
      parsed.request,
    );
  } catch (error) {
    return { error: synaxisMessageOf(error), values };
  }
  redirect(pathOf(ref));
}

/** Starts, ends or cancels the meeting. */
export async function transitionMeetingAction(
  ref: MeetingRef & { action: MeetingAction },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  if (!isMeetingAction(ref.action)) return { error: "Unknown action." };
  try {
    await transitionMeeting(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.version,
      ref.action,
    );
  } catch (error) {
    return { error: synaxisMessageOf(error) };
  }
  refresh();
  return {};
}

/** Adds a person, guest, agent or council; `names` gives agents' and councils' names. */
export async function addParticipantAction(
  ref: MeetingRef & { names: [string, string][] },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  const values = valuesOf(form);
  const parsed = participantOf(values, new Map(ref.names));
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await addMeetingParticipant(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.version,
      parsed.request,
    );
  } catch (error) {
    return { error: synaxisMessageOf(error), values };
  }
  refresh();
  return {};
}

/** Changes a participant's role, or records their answer (invited, accepted, declined). */
export async function updateParticipantAction(
  ref: MeetingRef & { participantId: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  const values = valuesOf(form);
  const role = PARTICIPANT_ROLES.find((entry) => entry.value === values.role);
  const status = values.status;
  if (!role) return { error: "Choose a role." };
  if (status !== "invited" && status !== "accepted" && status !== "declined") {
    return { error: "Choose their answer." };
  }
  try {
    await updateMeetingParticipant(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.participantId,
      ref.version,
      { role: role.value, status },
    );
  } catch (error) {
    return { error: synaxisMessageOf(error) };
  }
  refresh();
  return {};
}

export async function removeParticipantAction(
  ref: MeetingRef & { participantId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  try {
    await removeMeetingParticipant(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.participantId,
      ref.version,
    );
  } catch (error) {
    return { error: synaxisMessageOf(error) };
  }
  refresh();
  return {};
}

/** Adds a call on another platform by its link. */
export async function addChannelAction(
  ref: MeetingRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  const values = valuesOf(form);
  const url = (values.url ?? "").trim();
  if (!isCallUrl(url)) {
    return { error: "The call's link must be an https address.", values };
  }
  try {
    await addMeetingChannel(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.version,
      { medium: "external_call", url },
    );
  } catch (error) {
    return { error: synaxisMessageOf(error), values };
  }
  refresh();
  return {};
}

/**
 * Adds the meeting's conversation with agents (a project's meeting): its
 * council, or its one agent, answers its people in a session that opens
 * when the meeting starts.
 */
export async function addConversationAction(
  ref: MeetingRef,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  try {
    await addMeetingChannel(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.version,
      { medium: "aether_text" },
    );
  } catch (error) {
    // Synaxis says why (no project, one already, …): its detail is shown.
    return {
      error: messageOf(error, {
        FORBIDDEN:
          "Your role doesn't allow that: meetings need editor or above in the project.",
        VERSION_MISMATCH:
          "The meeting has changed meanwhile; reload to see it.",
      }),
    };
  }
  refresh();
  return {};
}

/**
 * Adds the meeting's room: Aether-os hosts the call (LiveKit), opened when
 * the meeting starts; its people join it from the meeting's page.
 */
export async function addRoomAction(ref: MeetingRef): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  try {
    await addMeetingChannel(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.version,
      { medium: "aether_room" },
    );
  } catch (error) {
    // Synaxis says why (one already, rooms not set up here, …).
    return {
      error: messageOf(error, {
        FORBIDDEN:
          "Your role doesn't allow that: meetings need editor or above in the project.",
        VERSION_MISMATCH:
          "The meeting has changed meanwhile; reload to see it.",
      }),
    };
  }
  refresh();
  return {};
}

/** What joining a room gives the browser: where, and the token to get in. */
export type RoomJoinState =
  | { ok: true; url: string; token: string; expiresAt: string }
  | { ok: false; error: string };

/**
 * A join token for the signed-in person in the meeting's room: only a
 * person taking part, with their own sign-in (Synaxis checks).
 */
export async function joinRoomAction(
  ref: Omit<MeetingRef, "version"> & { channelId: string },
): Promise<RoomJoinState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  try {
    const join = await joinMeetingRoom(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.channelId,
    );
    return {
      ok: true,
      url: join.url,
      token: join.token,
      expiresAt: join.expiresAt,
    };
  } catch (error) {
    return {
      ok: false,
      error: messageOf(error, {
        MEETING_NOT_PARTICIPANT:
          "Only the meeting's people join its room: ask its organizer to add you.",
      }),
    };
  }
}

export async function removeChannelAction(
  ref: MeetingRef & { channelId: string },
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, pathOf(ref));
  try {
    await removeMeetingChannel(
      session.accessToken,
      ref.organizationId,
      ref.meetingId,
      ref.channelId,
      ref.version,
    );
  } catch (error) {
    return { error: synaxisMessageOf(error) };
  }
  refresh();
  return {};
}

/** Saves the organization's meeting settings, if they haven't changed since the page was read. */
export async function saveMeetingSettingsAction(
  ref: { organizationId: string; version: number },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    meetingSettingsPath(ref.organizationId),
  );
  const values = valuesOf(form);
  const parsed = meetingSettingsOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    await updateMeetingSettings(
      session.accessToken,
      ref.organizationId,
      ref.version,
      parsed.request,
    );
  } catch (error) {
    return {
      error: messageOf(error, {
        FORBIDDEN:
          "Only the organization's owners and admins change its meeting settings.",
        VERSION_MISMATCH:
          "The settings have changed meanwhile; reload to see them.",
      }),
      values,
    };
  }
  refresh();
  return { notice: "Saved." };
}
