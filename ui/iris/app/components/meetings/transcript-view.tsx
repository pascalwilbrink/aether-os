import Link from "next/link";
import { redirect } from "next/navigation";

import {
  getMeeting,
  getMeetingTranscript,
  listTranscriptSegments,
} from "@/lib/api/synaxis";
import {
  mappingNote,
  offsetLabel,
  speakerNames,
  transcriptDownloadHref,
  transcriptPath,
  transcriptStatusLabel,
} from "@/lib/meeting-media";
import {
  activeParticipants,
  channelLabel,
  meetingPath,
  type MeetingScope,
} from "@/lib/meetings";
import { formatTime } from "@/lib/tasks";

import { SpeakerForm } from "./media-forms";

const PAGE = 500;

/**
 * A meeting's transcript: its speakers and who each is (mapped by hand to
 * the meeting's participants), what was said in order, 500 segments a
 * page (`?after=`), and its downloads. What was said is untrusted text,
 * shown as text.
 */
export async function TranscriptView({
  token,
  scope,
  meetingId,
  transcriptId,
  after,
}: {
  token: string;
  scope: MeetingScope;
  meetingId: string;
  transcriptId: string;
  after: number | null;
}) {
  const [meeting, transcript, segments] = await Promise.all([
    getMeeting(token, scope.organizationId, meetingId),
    getMeetingTranscript(token, scope.organizationId, meetingId, transcriptId),
    listTranscriptSegments(
      token,
      scope.organizationId,
      meetingId,
      transcriptId,
      after,
      PAGE,
    ),
  ]);
  if ((meeting.projectId ?? null) !== scope.projectId) {
    redirect(transcriptPath(meeting, transcriptId));
  }
  const participants = activeParticipants(meeting);
  const names = speakerNames(transcript.speakers, participants);
  const choices = participants.map((p) => ({
    value: p.id,
    label: p.displayName,
  }));
  const channel = meeting.channels.find((c) => c.id === transcript.channelId);
  const here = transcriptPath(meeting, transcriptId);
  const ref = { ...scope, meetingId };

  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <p className="text-sm">
          <Link href={meetingPath(meeting)} className="underline">
            {meeting.title}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">
          Transcript of{" "}
          {channel ? channelLabel(channel).toLowerCase() : "a call"}
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {transcriptStatusLabel(transcript.status)}
          {transcript.current ? "" : " (a later one replaced it)"} ·{" "}
          {transcript.segmentCount} segments
          {transcript.language ? ` · ${transcript.language}` : ""} · kept{" "}
          {formatTime(transcript.createdAt)}
        </p>
        <p className="flex gap-4 text-sm">
          <a
            href={transcriptDownloadHref(
              scope.organizationId,
              meetingId,
              transcriptId,
              "markdown",
            )}
            className="underline"
          >
            Download as Markdown
          </a>
          <a
            href={transcriptDownloadHref(
              scope.organizationId,
              meetingId,
              transcriptId,
              "json",
            )}
            className="underline"
          >
            Download as JSON
          </a>
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">Speakers</h2>
        {transcript.speakers.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Nobody was told apart.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {transcript.speakers.map((speaker) => {
              const note = mappingNote(speaker, participants);
              return (
                <li
                  key={speaker.speakerKey}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm"
                >
                  <span className="font-medium">
                    {names.get(speaker.speakerKey)?.name}
                  </span>
                  <span className="text-xs text-zinc-500">
                    heard as &ldquo;{speaker.label || "nobody named"}&rdquo;
                    {note ? ` · ${note}` : ""}
                  </span>
                  <span className="ml-auto">
                    <SpeakerForm
                      meeting={ref}
                      transcriptId={transcriptId}
                      speakerKey={speaker.speakerKey}
                      participantId={speaker.participantId}
                      participants={choices}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-zinc-500">
          Mapping a speaker changes who the transcript says spoke, never what
          was said.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">What was said</h2>
        {segments.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Nothing{after !== null ? " more" : ""}.
          </p>
        ) : (
          <ol className="space-y-2 text-sm">
            {segments.items.map((segment) => {
              const speaker = segment.speakerKey
                ? names.get(segment.speakerKey)
                : undefined;
              return (
                <li key={segment.ordinal} className="flex gap-3">
                  <span className="w-16 shrink-0 text-right font-mono text-xs text-zinc-500">
                    {offsetLabel(segment.startMs)}
                  </span>
                  <span>
                    <span
                      className={
                        speaker?.confirmed
                          ? "font-medium"
                          : "font-medium text-zinc-500"
                      }
                    >
                      {speaker?.name ?? "Someone"}:
                    </span>{" "}
                    <span className="whitespace-pre-wrap">{segment.text}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <p className="flex gap-4 text-sm">
          {after !== null ? (
            <Link href={here} className="underline">
              From the start
            </Link>
          ) : null}
          {segments.nextAfter !== null ? (
            <Link
              href={`${here}?after=${segments.nextAfter}`}
              className="underline"
            >
              Later
            </Link>
          ) : null}
        </p>
      </section>
    </div>
  );
}
