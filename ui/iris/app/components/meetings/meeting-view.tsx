import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { loadAssignees } from "@/app/components/work/assignees";
import { getMeeting } from "@/lib/api/synaxis";
import {
  activeParticipants,
  allowedRetentions,
  channelLabel,
  channelStatusLabel,
  conversationPath,
  isOpen,
  meetingActionLabel,
  meetingActions,
  meetingFieldsOf,
  meetingPath,
  meetingsPath,
  participantKindLabel,
  participantRoleLabel,
  participantStatusLabel,
  retentionLabel,
  scheduleLabel,
  type MeetingScope,
} from "@/lib/meetings";
import { isBotActive } from "@/lib/meeting-media";
import { formatTime } from "@/lib/tasks";

import {
  addConversationAction,
  addRoomAction,
  removeChannelAction,
  removeParticipantAction,
  transitionMeetingAction,
  type MeetingRef,
} from "./actions";
import { LiveMeeting } from "./live-meeting";
import { MeetingConversation } from "./meeting-conversation";
import { MeetingRoom } from "./meeting-room";
import { settingsOrDefaults, timeZones } from "./meeting-list";
import {
  AddChannelForm,
  AddParticipantForm,
  MeetingEditForm,
  ParticipantForm,
} from "./meeting-forms";
import { MeetingMedia } from "./meeting-media";
import { MeetingStatusChip } from "./status-chip";

const CONTEXT_LABELS = {
  work_item: "Work",
  knowledge_item: "Knowledge",
  knowledge_resource: "Governed knowledge",
  meeting: "Meeting",
} as const;

/**
 * A meeting (Synaxis): when and where, its status and transitions, who
 * takes part, its calls, agenda and context, and its content's form while
 * it's open; followed live. A meeting of another scope redirects to its own.
 */
export async function MeetingView({
  token,
  scope,
  meetingId,
  me,
}: {
  token: string;
  scope: MeetingScope;
  meetingId: string;
  /** The person reading (their Pistis `sub`), for the conversation's chat. */
  me: string;
}) {
  const meeting = await getMeeting(token, scope.organizationId, meetingId);
  if ((meeting.projectId ?? null) !== scope.projectId) {
    redirect(meetingPath(meeting));
  }
  const [directory, settings] = await Promise.all([
    loadAssignees(token, scope.organizationId),
    settingsOrDefaults(token, scope.organizationId),
  ]);
  const ref: MeetingRef = { ...scope, meetingId, version: meeting.version };
  const open = isOpen(meeting.status);
  const participants = activeParticipants(meeting);
  const taking = new Set(
    participants.map((participant) =>
      participant.personId
        ? `person:${participant.personId}`
        : participant.agentId
          ? `agent:${participant.agentId}`
          : participant.councilId
            ? `council:${participant.councilId}`
            : "",
    ),
  );
  const notYet = (options: { value: string; label: string }[]) =>
    options.filter((option) => !taking.has(option.value));
  const names = [...directory.names].filter(
    ([key]) => key.startsWith("agent:") || key.startsWith("council:"),
  );
  const organizerName =
    participants.find((participant) => participant.role === "organizer")
      ?.displayName ?? meeting.organizerId;

  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <p className="text-sm">
          <Link href={meetingsPath(scope)} className="underline">
            Meetings
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{meeting.title}</h1>
          <MeetingStatusChip status={meeting.status} />
          {open || meeting.bots.some((bot) => isBotActive(bot.status)) ? (
            <LiveMeeting
              streamPath={`/orgs/${scope.organizationId}/meetings/${meeting.id}/stream`}
            />
          ) : null}
        </div>
        {meeting.purpose ? (
          <p className="text-zinc-700 dark:text-zinc-300">{meeting.purpose}</p>
        ) : null}
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-zinc-500">When</dt>
          <dd>{scheduleLabel(meeting)}</dd>
          {meeting.startedAt ? (
            <>
              <dt className="text-zinc-500">Started</dt>
              <dd>{formatTime(meeting.startedAt)}</dd>
            </>
          ) : null}
          {meeting.endedAt ? (
            <>
              <dt className="text-zinc-500">
                {meeting.status === "cancelled" ? "Cancelled" : "Ended"}
              </dt>
              <dd>{formatTime(meeting.endedAt)}</dd>
            </>
          ) : null}
          <dt className="text-zinc-500">Organizer</dt>
          <dd>{organizerName}</dd>
          <dt className="text-zinc-500">May keep</dt>
          <dd>{retentionLabel(meeting.retention)}</dd>
        </dl>
        {open ? (
          <div className="flex flex-wrap gap-2 pt-2">
            {meetingActions(meeting.status).map((action) => (
              <ActionButton
                key={action}
                action={transitionMeetingAction.bind(null, { ...ref, action })}
                label={meetingActionLabel(action)}
                pendingLabel="…"
                primary={action === "start"}
                confirmText={
                  action === "cancel"
                    ? "Cancel this meeting? It can't be reopened."
                    : action === "end"
                      ? "End this meeting? It can't be reopened."
                      : undefined
                }
              />
            ))}
          </div>
        ) : null}
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">Taking part</h2>
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {participants.map((participant) => (
            <li
              key={participant.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm"
            >
              <span className="font-medium">{participant.displayName}</span>
              <span className="text-xs text-zinc-500">
                {participantKindLabel(participant.kind)}
                {participant.email ? ` · ${participant.email}` : ""} ·{" "}
                {participantRoleLabel(participant.role)} ·{" "}
                {participantStatusLabel(participant.status)}
              </span>
              {open && participant.role !== "organizer" ? (
                <span className="ml-auto flex flex-wrap items-center gap-3">
                  <ParticipantForm meeting={ref} participant={participant} />
                  <ActionButton
                    action={removeParticipantAction.bind(null, {
                      ...ref,
                      participantId: participant.id,
                    })}
                    label="Remove"
                    pendingLabel="Removing…"
                  />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {open ? (
          <AddParticipantForm
            meeting={ref}
            choices={[
              { label: "People", options: notYet(directory.persons) },
              { label: "Agents", options: notYet(directory.agents) },
              { label: "Councils", options: notYet(directory.councils) },
            ]}
            names={names}
            guests={settings?.externalParticipants ?? false}
          />
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Calls</h2>
        {meeting.channels.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No call linked.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {meeting.channels.map((channel) => (
              <li
                key={channel.id}
                className="flex flex-wrap items-center gap-3"
              >
                <span className="font-medium">{channelLabel(channel)}</span>
                {channel.url ? (
                  <a
                    href={channel.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="break-all underline"
                  >
                    {channel.url}
                  </a>
                ) : null}
                {conversationPath(scope, channel) ? (
                  <Link
                    href={conversationPath(scope, channel)!}
                    className="underline"
                  >
                    {channel.status === "live"
                      ? "Its session"
                      : "Read it in its session"}
                  </Link>
                ) : channel.medium === "aether_text" ? (
                  <span className="text-xs text-zinc-500">
                    Opens when the meeting starts, with its council or its one
                    agent
                  </span>
                ) : channel.medium === "aether_room" &&
                  channel.status === "pending" ? (
                  <span className="text-xs text-zinc-500">
                    Opens when the meeting starts; its people join it here
                  </span>
                ) : null}
                <span className="text-xs text-zinc-500">
                  {channelStatusLabel(channel.status)}
                </span>
                {open && !channel.sessionId ? (
                  <ActionButton
                    action={removeChannelAction.bind(null, {
                      ...ref,
                      channelId: channel.id,
                    })}
                    label="Remove"
                    pendingLabel="Removing…"
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {open ? <AddChannelForm meeting={ref} /> : null}
        {open &&
        scope.projectId &&
        !meeting.channels.some(
          (channel) => channel.medium === "aether_text",
        ) ? (
          <ActionButton
            action={addConversationAction.bind(null, ref)}
            label="Add a conversation with agents"
            pendingLabel="Adding…"
          />
        ) : null}
        {open &&
        !meeting.channels.some(
          (channel) => channel.medium === "aether_room",
        ) ? (
          <ActionButton
            action={addRoomAction.bind(null, ref)}
            label="Add a room in Aether-os"
            pendingLabel="Adding…"
          />
        ) : null}
      </section>

      {meeting.channels
        .filter(
          (channel) =>
            channel.medium === "aether_room" && channel.status === "live",
        )
        .map((channel) => (
          <section key={channel.id} className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">Room</h2>
            <MeetingRoom
              scope={scope}
              meetingId={meeting.id}
              channelId={channel.id}
            />
          </section>
        ))}

      {scope.projectId
        ? meeting.channels
            .filter(
              (channel) =>
                channel.medium === "aether_text" && channel.sessionId,
            )
            .map((channel) => (
              <Suspense
                key={channel.id}
                fallback={<p className="text-sm">Loading the conversation…</p>}
              >
                <MeetingConversation
                  token={token}
                  organizationId={scope.organizationId}
                  projectId={scope.projectId!}
                  sessionId={channel.sessionId!}
                  me={me}
                />
              </Suspense>
            ))
        : null}

      <MeetingMedia token={token} scope={scope} meeting={meeting} />

      <section className="space-y-3">
        <h2 className="font-medium">Agenda</h2>
        {meeting.agenda.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">No agenda.</p>
        ) : (
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {meeting.agenda.map((item) => (
              <li key={item.key}>
                {item.title}
                {item.minutes ? (
                  <span className="text-zinc-500"> · {item.minutes} min</span>
                ) : null}
                {item.notes ? (
                  <p className="text-zinc-600 dark:text-zinc-400">
                    {item.notes}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
        {meeting.description ? (
          <p className="whitespace-pre-wrap text-sm">{meeting.description}</p>
        ) : null}
        {meeting.context.length ? (
          <>
            <h3 className="text-sm font-medium">About</h3>
            <ul className="space-y-1 text-sm">
              {meeting.context.map((ref) => (
                <li key={`${ref.kind}:${ref.id}`}>
                  <span className="text-zinc-500">
                    {CONTEXT_LABELS[ref.kind]}:
                  </span>{" "}
                  {ref.title ?? ref.id}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      {open ? (
        <section className="space-y-3">
          <h2 className="font-medium">Change it</h2>
          <MeetingEditForm
            meeting={ref}
            start={meetingFieldsOf(meeting)}
            retentions={allowedRetentions(settings?.maxRetention ?? "video")}
            timeZones={timeZones()}
          />
        </section>
      ) : null}
    </div>
  );
}
