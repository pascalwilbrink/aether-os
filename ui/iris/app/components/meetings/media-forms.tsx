"use client";

import { useActionState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";
import { Select, type Option } from "@/app/components/work/work-forms";
import type { BotCapability, RecallRegion } from "@/lib/meeting-media";
import type { Retention } from "@/lib/meetings";

import type { FormState } from "@/app/orgs/[organizationId]/projects/[projectId]/actions";
import {
  connectRecallAction,
  mapSpeakerAction,
  sendBotAction,
  type MeetingMediaRef,
} from "./media-actions";

/**
 * Sends a notes bot into one of the meeting's calls: the call, and what it
 * does (none checked: what the meeting may keep).
 */
export function SendBotForm({
  meeting,
  retention,
  idempotencyKey,
  calls,
  capabilities,
}: {
  meeting: MeetingMediaRef;
  retention: Retention;
  idempotencyKey: string;
  calls: readonly Option[];
  capabilities: readonly { value: BotCapability; label: string }[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    sendBotAction.bind(null, { ...meeting, retention, idempotencyKey }),
    {},
  );
  const values = state.values ?? {};
  return (
    <form action={action} className="max-w-3xl space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block flex-1 text-sm">
          The call it joins
          <Select
            name="channelId"
            choices={calls}
            values={values}
            fallback={calls[0]?.value ?? ""}
          />
        </label>
        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className="sr-only">What it does</legend>
          {capabilities.map((capability) => (
            <label key={capability.value} className="flex items-center gap-1">
              <input
                type="checkbox"
                name="capabilities"
                value={capability.value}
                defaultChecked={capability.value !== "live_transcript"}
                disabled={capability.value === "transcribe"}
              />
              {capability.label}
            </label>
          ))}
          {/* A disabled box isn't sent: transcribing always is. */}
          <input type="hidden" name="capabilities" value="transcribe" />
        </fieldset>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Sending…" : "Send the notes bot"}
        </button>
      </div>
      <p className="text-xs text-zinc-500">
        It joins under the organization&apos;s bot name, says it&apos;s
        recording, and is sent 15 minutes before the meeting starts (at once
        when that has passed). Someone in the call may have to let it in. A live
        transcript shows what&apos;s said on this page as the call goes on
        (English only), and the final transcript replaces it afterwards.
      </p>
      <FormError error={state.error} />
    </form>
  );
}

/** Who a transcript's speaker is: one of the meeting's participants, or nobody yet. */
export function SpeakerForm({
  meeting,
  transcriptId,
  speakerKey,
  participantId,
  participants,
}: {
  meeting: MeetingMediaRef;
  transcriptId: string;
  speakerKey: string;
  participantId: string | null;
  participants: readonly Option[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    mapSpeakerAction.bind(null, { ...meeting, transcriptId, speakerKey }),
    {},
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <select
        key={participantId ?? ""}
        name="participantId"
        defaultValue={participantId ?? ""}
        aria-label="Who this is"
        className={`${inputClass} mt-0 w-auto`}
      >
        <option value="">Not known</option>
        {participants.map((participant) => (
          <option key={participant.value} value={participant.value}>
            {participant.label}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
      <FormError error={state.error} />
    </form>
  );
}

/** Connects the organization's Recall.ai account, or replaces its key and secret. */
export function RecallConnectionForm({
  organizationId,
  version,
  region,
  connected,
  regions,
}: {
  organizationId: string;
  version: number;
  region: RecallRegion | null;
  connected: boolean;
  regions: readonly { value: RecallRegion; label: string }[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    connectRecallAction.bind(null, { organizationId, version }),
    {},
  );
  const values = state.values ?? { region: region ?? "us-east-1" };
  return (
    <form action={action} className="max-w-xl space-y-4">
      <label className="block text-sm">
        Region of the Recall.ai account
        <Select
          name="region"
          choices={regions}
          values={values}
          fallback="us-east-1"
        />
      </label>
      <label className="block text-sm">
        API key
        <input
          name="apiKey"
          type="password"
          required
          autoComplete="off"
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        Webhook signing secret
        <input
          name="webhookSecret"
          type="password"
          required
          autoComplete="off"
          placeholder="whsec_…"
          className={inputClass}
        />
        <span className="mt-1 block text-xs text-zinc-500">
          From the webhook endpoint you add in Recall.ai&apos;s dashboard. Both
          are kept in OpenBao and never shown again.
        </span>
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending
          ? "Checking the key…"
          : connected
            ? "Replace the key"
            : "Connect Recall.ai"}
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
