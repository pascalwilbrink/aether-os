import Link from "next/link";
import { randomUUID } from "node:crypto";
import { unstable_rethrow } from "next/navigation";

import { orUnavailable } from "@/lib/api/http";
import { listDepartments, listTeams } from "@/lib/api/polis";
import { getMeetingSettings, listMeetings } from "@/lib/api/synaxis";
import {
  activeParticipants,
  allowedRetentions,
  channelLabel,
  MEETING_STATUSES,
  meetingSettingsPath,
  meetingsPath,
  meetingStatus,
  scheduleLabel,
  type MeetingScope,
  type MeetingStatus,
} from "@/lib/meetings";

import { NewMeetingForm } from "./meeting-forms";
import { MeetingStatusChip } from "./status-chip";

/** The settings, or the defaults when Synaxis can't say (the form is checked again there). */
export async function settingsOrDefaults(
  token: string,
  organizationId: string,
) {
  try {
    return await getMeetingSettings(token, organizationId);
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/** Every IANA time zone this runtime knows, UTC first. */
export const timeZones = () => [
  "UTC",
  ...Intl.supportedValuesOf("timeZone").filter((zone) => zone !== "UTC"),
];

/**
 * The meetings of a scope (Synaxis): a project's, or the organization's
 * own; the first 100 soonest first, filtered by status, and a form to
 * schedule one.
 */
export async function MeetingList({
  token,
  scope,
  status,
}: {
  token: string;
  scope: MeetingScope;
  status: MeetingStatus | undefined;
}) {
  const path = meetingsPath(scope);
  const [meetings, settings, departments, teams] = await Promise.all([
    orUnavailable(
      listMeetings(token, scope.organizationId, scope.projectId, { status }),
    ),
    settingsOrDefaults(token, scope.organizationId),
    scope.projectId
      ? { items: [], unavailable: false }
      : orUnavailable(listDepartments(token, scope.organizationId)).catch(
          (error) => {
            unstable_rethrow(error);
            return { items: [], unavailable: true };
          },
        ),
    scope.projectId
      ? { items: [], unavailable: false }
      : orUnavailable(listTeams(token, scope.organizationId)).catch((error) => {
          unstable_rethrow(error);
          return { items: [], unavailable: true };
        }),
  ]);
  const chip = (active: boolean) =>
    `rounded-full px-2 py-0.5 text-xs ${active ? "bg-indigo-600 text-white" : "border border-zinc-300 dark:border-zinc-700"}`;
  const owners = [
    { value: "", label: "The organization" },
    ...departments.items
      .filter((department) => department.status === "active")
      .map((department) => ({
        value: `department:${department.id}`,
        label: `Department: ${department.name}`,
      })),
    ...teams.items
      .filter((team) => team.status === "active")
      .map((team) => ({
        value: `team:${team.id}`,
        label: `Team: ${team.name}`,
      })),
  ];

  return (
    <>
      <section className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Link href={path} className={chip(!status)}>
            All
          </Link>
          {MEETING_STATUSES.map((value) => (
            <Link
              key={value}
              href={`${path}?status=${value}`}
              className={chip(status === value)}
            >
              {meetingStatus(value).label}
            </Link>
          ))}
        </div>
        {meetings.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Meetings can&apos;t be shown right now (Synaxis isn&apos;t
            answering).
          </p>
        ) : meetings.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {status ? "No meetings with this status." : "No meetings yet."}
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {meetings.items.map((meeting) => {
              const people = activeParticipants(meeting).length;
              return (
                <li
                  key={meeting.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm"
                >
                  <MeetingStatusChip status={meeting.status} />
                  <Link
                    href={`${path}/${meeting.id}`}
                    className="font-medium hover:underline"
                  >
                    {meeting.title}
                  </Link>
                  <span className="text-xs text-zinc-500">
                    {scheduleLabel(meeting)}
                    {meeting.channels.length
                      ? ` · ${channelLabel(meeting.channels[0])}`
                      : ""}
                  </span>
                  <span className="ml-auto text-xs text-zinc-600 dark:text-zinc-400">
                    {people === 1 ? "1 taking part" : `${people} taking part`}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">New meeting</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          What a meeting may keep and whether it may have guests are the
          organization&apos;s{" "}
          <Link
            href={meetingSettingsPath(scope.organizationId)}
            className="underline"
          >
            meeting settings
          </Link>
          .
        </p>
        <NewMeetingForm
          scope={scope}
          idempotencyKey={randomUUID()}
          owners={owners}
          retentions={allowedRetentions(settings?.maxRetention ?? "video")}
          timeZones={timeZones()}
        />
      </section>
    </>
  );
}
