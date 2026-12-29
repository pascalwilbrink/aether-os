import { randomUUID } from "node:crypto";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";

import { ActionButton } from "@/app/components/action-forms";
import {
  listMeetingAttendance,
  listMeetingRecordings,
  listMeetingTranscripts,
  listTranscriptSegments,
  type Meeting,
  type Transcript,
} from "@/lib/api/synaxis";
import { formatBytes } from "@/lib/files";
import {
  botFailureText,
  botStatusLabel,
  callsForBots,
  capabilitiesAllowed,
  capabilitiesLabel,
  CAPABILITIES,
  isBotActive,
  recordingDownloadHref,
  recordingStatusLabel,
  speakerNames,
  transcriptPath,
  transcriptStatusLabel,
} from "@/lib/meeting-media";
import {
  activeParticipants,
  channelLabel,
  isOpen,
  meetingSettingsPath,
  type MeetingScope,
} from "@/lib/meetings";
import { formatTime } from "@/lib/tasks";

import {
  deleteRecordingAction,
  leaveBotAction,
  type MeetingMediaRef,
} from "./media-actions";
import { LiveTranscript } from "./live-transcript";
import { SendBotForm } from "./media-forms";

/** How much of a live transcript the page starts with. */
const LIVE_TAIL = 200;

/** A list from Synaxis, or null when it can't be read (the rest of the page still shows). */
async function settled<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

const unavailable = (
  <p className="text-sm text-zinc-600 dark:text-zinc-400">
    Synaxis can&apos;t list these right now.
  </p>
);

/**
 * A meeting's notes bots (sending one, calling it back), and what they
 * kept: recordings, transcripts and who joined and left.
 */
export async function MeetingMedia({
  token,
  scope,
  meeting,
}: {
  token: string;
  scope: MeetingScope;
  meeting: Meeting;
}) {
  const ref: MeetingMediaRef = { ...scope, meetingId: meeting.id };
  const [recordings, transcripts, attendance] = await Promise.all([
    settled(listMeetingRecordings(token, scope.organizationId, meeting.id)),
    settled(listMeetingTranscripts(token, scope.organizationId, meeting.id)),
    settled(listMeetingAttendance(token, scope.organizationId, meeting.id)),
  ]);
  const open = isOpen(meeting.status);
  const channels = new Map(meeting.channels.map((c) => [c.id, c]));
  const callName = (channelId: string) => {
    const channel = channels.get(channelId);
    return channel ? channelLabel(channel) : "A call";
  };
  const calls = callsForBots(meeting.channels, meeting.bots).map((channel) => ({
    value: channel.id,
    label: `${channelLabel(channel)}${channel.url ? ` · ${channel.url}` : ""}`,
  }));
  const allowed = capabilitiesAllowed(meeting.retention);
  const participants = new Map(
    activeParticipants(meeting).map((p) => [p.id, p.displayName]),
  );

  // Active bots writing a live transcript, with what they wrote so far.
  const liveBots = meeting.bots.filter(
    (bot) =>
      isBotActive(bot.status) && bot.capabilities.includes("live_transcript"),
  );
  const live = await Promise.all(
    liveBots.map(async (bot) => {
      const transcript =
        transcripts?.items.find(
          (t: Transcript) => t.kind === "live" && t.botId === bot.id,
        ) ?? null;
      const page = transcript
        ? await settled(
            listTranscriptSegments(
              token,
              scope.organizationId,
              meeting.id,
              transcript.id,
              transcript.segmentCount > LIVE_TAIL
                ? transcript.segmentCount - LIVE_TAIL - 1
                : null,
              LIVE_TAIL,
            ),
          )
        : null;
      return {
        bot,
        transcript,
        segments: page?.items ?? [],
        names: Object.fromEntries(
          speakerNames(transcript?.speakers ?? [], activeParticipants(meeting)),
        ),
      };
    }),
  );

  return (
    <>
      {live.length > 0 ? (
        <section className="space-y-3">
          <h2 className="font-medium">Live transcript</h2>
          {live.map(({ bot, transcript, segments, names }) => (
            <div key={bot.id} className="space-y-1">
              {live.length > 1 ? (
                <p className="text-sm font-medium">{callName(bot.channelId)}</p>
              ) : null}
              <LiveTranscript
                transcriptId={transcript?.id ?? null}
                channelId={bot.channelId}
                initial={segments}
                names={names}
              />
            </div>
          ))}
          <p className="text-xs text-zinc-500">
            As the notes bot hears it, a few seconds behind; speakers the call
            doesn&apos;t name are greyed. The final transcript replaces it when
            the call ends.
          </p>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-medium">Notes bot</h2>
        {meeting.bots.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No notes bot sent.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {meeting.bots.map((bot) => (
              <li key={bot.id} className="flex flex-wrap items-center gap-3">
                <span className="font-medium">{bot.displayName}</span>
                <span className="text-xs text-zinc-500">
                  {callName(bot.channelId)} ·{" "}
                  {capabilitiesLabel(bot.capabilities)} ·{" "}
                  {botStatusLabel(bot.status)} since{" "}
                  {formatTime(bot.statusSince)}
                </span>
                {bot.failure ? (
                  <span className="text-xs text-red-700 dark:text-red-400">
                    {botFailureText(bot.failure)}
                  </span>
                ) : null}
                {isBotActive(bot.status) ? (
                  <ActionButton
                    action={leaveBotAction.bind(null, {
                      ...ref,
                      botId: bot.id,
                    })}
                    label={bot.status === "requested" ? "Don't send" : "Leave"}
                    pendingLabel="…"
                    confirmText="Call the notes bot back? What it recorded so far is kept."
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {open && calls.length ? (
          <SendBotForm
            meeting={ref}
            retention={meeting.retention}
            idempotencyKey={randomUUID()}
            calls={calls}
            capabilities={CAPABILITIES.filter(({ value }) =>
              allowed.includes(value),
            )}
          />
        ) : open ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {meeting.channels.some((c) => c.medium === "external_call")
              ? "Every call has a notes bot."
              : "Add a call's link first: the bot joins a call."}
          </p>
        ) : null}
        <p className="text-xs text-zinc-500">
          Notes bots come from the organization&apos;s Recall.ai account,{" "}
          <Link
            href={meetingSettingsPath(scope.organizationId)}
            className="underline"
          >
            connected in the meeting settings
          </Link>
          .
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Transcripts</h2>
        {transcripts === null ? (
          unavailable
        ) : transcripts.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No transcript yet: a notes bot&apos;s comes once the call ends.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {transcripts.items.map((transcript) => (
              <li
                key={transcript.id}
                className="flex flex-wrap items-center gap-3"
              >
                <Link
                  href={transcriptPath(
                    { ...scope, id: meeting.id },
                    transcript.id,
                  )}
                  className="font-medium underline"
                >
                  {callName(transcript.channelId)}
                </Link>
                <span className="text-xs text-zinc-500">
                  {transcript.kind === "live"
                    ? "Live"
                    : transcriptStatusLabel(transcript.status)}
                  {transcript.kind === "live" || transcript.current
                    ? ""
                    : " (replaced)"}{" "}
                  · {transcript.segmentCount} segments ·{" "}
                  {transcript.speakers.length} speakers
                  {transcript.speakers.some((s) => !s.participantId)
                    ? `, ${transcript.speakers.filter((s) => !s.participantId).length} not known`
                    : ""}
                  {transcript.language ? ` · ${transcript.language}` : ""} ·{" "}
                  {formatTime(transcript.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Recordings</h2>
        {recordings === null ? (
          unavailable
        ) : recordings.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No recording.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {recordings.items.map((recording) => (
              <li
                key={recording.id}
                className="flex flex-wrap items-center gap-3"
              >
                <span className="font-medium">
                  {recording.medium === "video" ? "Video" : "Audio"} of{" "}
                  {callName(recording.channelId).toLowerCase()}
                </span>
                <span className="text-xs text-zinc-500">
                  {recordingStatusLabel(recording.status)}
                  {recording.sizeBytes !== null
                    ? ` · ${formatBytes(recording.sizeBytes)}`
                    : ""}{" "}
                  · {formatTime(recording.createdAt)}
                </span>
                {recording.failure ? (
                  <span className="text-xs text-red-700 dark:text-red-400">
                    {recording.failure}
                  </span>
                ) : null}
                {recording.status === "available" ? (
                  <>
                    <a
                      href={recordingDownloadHref(
                        scope.organizationId,
                        meeting.id,
                        recording.id,
                      )}
                      className="underline"
                    >
                      Download
                    </a>
                    <ActionButton
                      action={deleteRecordingAction.bind(null, {
                        ...ref,
                        recordingId: recording.id,
                      })}
                      label="Delete"
                      pendingLabel="Deleting…"
                      confirmText="Delete this recording? Its file is gone for good."
                    />
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Who joined</h2>
        {attendance === null ? (
          unavailable
        ) : attendance.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Nothing seen yet: a notes bot records who joins and leaves.
          </p>
        ) : (
          <ul className="space-y-1 text-sm">
            {attendance.items.map((entry) => (
              <li key={entry.id}>
                <span className="text-zinc-500">{formatTime(entry.at)}</span>{" "}
                {entry.participantId
                  ? (participants.get(entry.participantId) ?? entry.name)
                  : entry.name}{" "}
                {entry.action === "joined" ? "joined" : "left"}
                {entry.participantId ? null : (
                  <span className="text-xs text-zinc-500">
                    {" "}
                    (the name the call showed)
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
