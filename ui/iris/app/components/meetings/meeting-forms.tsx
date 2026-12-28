"use client";

import { useActionState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";
import { Select, type Option } from "@/app/components/work/work-forms";
import {
  PARTICIPANT_ROLES,
  type MeetingScope,
  type Participant,
  type Retention,
} from "@/lib/meetings";

import type { FormState } from "@/app/orgs/[organizationId]/projects/[projectId]/actions";
import {
  addChannelAction,
  addParticipantAction,
  createMeetingAction,
  saveMeetingSettingsAction,
  updateMeetingAction,
  updateParticipantAction,
  type MeetingRef,
} from "./actions";

/** A meeting's content: title, purpose, schedule, agenda and what may be kept. */
function MeetingFields({
  values,
  retentions,
  timeZones,
}: {
  values: Record<string, string>;
  retentions: readonly Option[];
  timeZones: readonly string[];
}) {
  return (
    <>
      <label className="block text-sm">
        Title
        <input
          name="title"
          required
          maxLength={200}
          defaultValue={values.title}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        What it&apos;s for <span className="text-zinc-500">(optional)</span>
        <input
          name="purpose"
          maxLength={1000}
          defaultValue={values.purpose}
          className={inputClass}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm">
          Starts <span className="text-zinc-500">(optional)</span>
          <input
            name="start"
            type="datetime-local"
            defaultValue={values.start}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Minutes <span className="text-zinc-500">(optional)</span>
          <input
            name="minutes"
            type="number"
            min={1}
            max={1440}
            defaultValue={values.minutes}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Time zone
          <Select
            name="timeZone"
            choices={timeZones.map((zone) => ({ value: zone, label: zone }))}
            values={values}
            fallback="UTC"
          />
        </label>
      </div>
      <label className="block text-sm">
        Agenda{" "}
        <span className="text-zinc-500">
          (one item per line, minutes in brackets: &quot;Demo (15)&quot;)
        </span>
        <textarea
          name="agenda"
          rows={4}
          defaultValue={values.agenda}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        Notes <span className="text-zinc-500">(optional, Markdown)</span>
        <textarea
          name="description"
          rows={3}
          defaultValue={values.description}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        What may be kept of it
        <Select
          name="retention"
          choices={retentions}
          values={values}
          fallback="transcript"
        />
      </label>
    </>
  );
}

/** A new meeting: its content, whose it is outside a project, and a call's link. */
export function NewMeetingForm({
  scope,
  idempotencyKey,
  owners,
  retentions,
  timeZones,
}: {
  scope: MeetingScope;
  idempotencyKey: string;
  /** Outside a project: the organization, or one of its departments or teams. */
  owners: readonly Option[];
  retentions: readonly Option[];
  timeZones: readonly string[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createMeetingAction.bind(null, { ...scope, idempotencyKey }),
    {},
  );
  const values = state.values ?? {};
  return (
    <form action={action} className="max-w-3xl space-y-3">
      <MeetingFields
        values={values}
        retentions={retentions}
        timeZones={timeZones}
      />
      {scope.projectId ? null : (
        <label className="block text-sm">
          Whose meeting
          <Select name="for" choices={owners} values={values} fallback="" />
        </label>
      )}
      <label className="block text-sm">
        The call&apos;s link{" "}
        <span className="text-zinc-500">
          (optional: Zoom, Google Meet, Microsoft Teams or another https link)
        </span>
        <input
          name="callUrl"
          type="url"
          defaultValue={values.callUrl}
          placeholder="https://"
          className={inputClass}
        />
      </label>
      <p className="text-xs text-zinc-500">
        You&apos;re its organizer; add the people, guests and agents taking part
        on its page.
      </p>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Scheduling…" : "Schedule meeting"}
      </button>
      <FormError error={state.error} />
    </form>
  );
}

/** A meeting's content, changed in place (with `If-Match`). */
export function MeetingEditForm({
  meeting,
  start,
  retentions,
  timeZones,
}: {
  meeting: MeetingRef;
  start: Record<string, string>;
  retentions: readonly Option[];
  timeZones: readonly string[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    updateMeetingAction.bind(null, meeting),
    {},
  );
  return (
    <form action={action} className="max-w-3xl space-y-3">
      <MeetingFields
        values={state.values ?? start}
        retentions={retentions}
        timeZones={timeZones}
      />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
      <FormError error={state.error} />
    </form>
  );
}

/** Adds someone: a person, an agent or council, or a guest by name (when the organization allows guests). */
export function AddParticipantForm({
  meeting,
  choices,
  names,
  guests,
}: {
  meeting: MeetingRef;
  choices: { label: string; options: readonly Option[] }[];
  names: [string, string][];
  guests: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    addParticipantAction.bind(null, { ...meeting, names }),
    {},
  );
  const values = state.values ?? {};
  return (
    <form action={action} className="max-w-3xl space-y-3">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <label className="block text-sm">
          Who
          <select
            key={`who:${values.who}`}
            name="who"
            defaultValue={values.who ?? ""}
            className={inputClass}
          >
            <option value="" disabled>
              Choose…
            </option>
            {choices.map((group) =>
              group.options.length ? (
                <optgroup key={group.label} label={group.label}>
                  {group.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
              ) : null,
            )}
            {guests ? <option value="guest">A guest (below)</option> : null}
          </select>
        </label>
        <label className="block text-sm">
          Role
          <Select
            name="role"
            choices={PARTICIPANT_ROLES}
            values={values}
            fallback="attendee"
          />
        </label>
      </div>
      {guests ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Guest&apos;s name
            <input
              name="guestName"
              maxLength={200}
              defaultValue={values.guestName}
              className={inputClass}
            />
          </label>
          <label className="block text-sm">
            Guest&apos;s email <span className="text-zinc-500">(optional)</span>
            <input
              name="guestEmail"
              type="email"
              defaultValue={values.guestEmail}
              className={inputClass}
            />
          </label>
        </div>
      ) : (
        <p className="text-xs text-zinc-500">
          Guests from outside the organization need its meeting settings to
          allow them.
        </p>
      )}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Adding…" : "Add"}
      </button>
      <FormError error={state.error} />
    </form>
  );
}

/** A participant's role and answer. */
export function ParticipantForm({
  meeting,
  participant,
}: {
  meeting: MeetingRef;
  participant: Pick<Participant, "id" | "role" | "status">;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    updateParticipantAction.bind(null, {
      ...meeting,
      participantId: participant.id,
    }),
    {},
  );
  const answer =
    participant.status === "accepted" || participant.status === "declined"
      ? participant.status
      : "invited";
  const small =
    "rounded-md border border-zinc-300 bg-transparent px-2 py-1 text-xs dark:border-zinc-700";
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <select
        key={`role:${participant.role}`}
        name="role"
        defaultValue={participant.role}
        aria-label="Role"
        className={small}
      >
        {PARTICIPANT_ROLES.map((role) => (
          <option key={role.value} value={role.value}>
            {role.label}
          </option>
        ))}
      </select>
      <select
        key={`status:${answer}`}
        name="status"
        defaultValue={answer}
        aria-label="Answer"
        className={small}
      >
        <option value="invited">Invited</option>
        <option value="accepted">Accepted</option>
        <option value="declined">Declined</option>
      </select>
      <button
        type="submit"
        disabled={pending}
        className="text-xs underline disabled:opacity-50"
      >
        {pending ? "Saving…" : "Save"}
      </button>
      <FormError error={state.error} />
    </form>
  );
}

/** Adds a call on another platform by its link. */
export function AddChannelForm({ meeting }: { meeting: MeetingRef }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    addChannelAction.bind(null, meeting),
    {},
  );
  return (
    <form action={action} className="flex max-w-3xl flex-wrap items-end gap-2">
      <label className="block flex-1 text-sm">
        A call&apos;s link
        <input
          name="url"
          type="url"
          required
          placeholder="https://"
          defaultValue={state.values?.url}
          className={inputClass}
        />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Adding…" : "Add call"}
      </button>
      <FormError error={state.error} />
    </form>
  );
}

/** The organization's meeting settings. */
export function MeetingSettingsForm({
  organizationId,
  version,
  start,
  retentions,
}: {
  organizationId: string;
  version: number;
  start: {
    maxRetention: Retention;
    externalParticipants: boolean;
    botName: string;
  };
  retentions: readonly Option[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    saveMeetingSettingsAction.bind(null, { organizationId, version }),
    {},
  );
  const values = state.values ?? {
    maxRetention: start.maxRetention,
    externalParticipants: start.externalParticipants ? "on" : "",
    botName: start.botName,
  };
  return (
    <form action={action} className="max-w-xl space-y-4">
      <label className="block text-sm">
        The most a meeting may keep
        <Select
          name="maxRetention"
          choices={retentions}
          values={values}
          fallback="transcript"
        />
        <span className="mt-1 block text-xs text-zinc-500">
          A meeting keeps this or less; recordings come with Synaxis&apos;s
          notes bot.
        </span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          key={`external:${values.externalParticipants}`}
          type="checkbox"
          name="externalParticipants"
          defaultChecked={values.externalParticipants === "on"}
        />
        Meetings may have guests from outside the organization
      </label>
      <label className="block text-sm">
        The notes bot&apos;s name
        <input
          name="botName"
          required
          maxLength={100}
          defaultValue={values.botName}
          className={inputClass}
        />
        <span className="mt-1 block text-xs text-zinc-500">
          What people see it called when it joins their call.
        </span>
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save settings"}
      </button>
      <FormError error={state.error} />
      {state.notice ? (
        <p className="text-sm text-emerald-700 dark:text-emerald-400">
          {state.notice}
        </p>
      ) : null}
    </form>
  );
}
