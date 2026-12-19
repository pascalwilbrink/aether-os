"use client";

import { useActionState } from "react";

import {
  buttonClass,
  dangerButtonClass,
  FormStatus,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/harmonia";

import type { FormState } from "@/lib/forms";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

/** Submits a draft for review, with a note for whoever reviews it. */
export function SubmitForm({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="flex flex-wrap items-end gap-3">
      <label className="block min-w-60 flex-1 text-sm">
        A note for the reviewer{" "}
        <span className="text-zinc-500">(optional)</span>
        <input name="comment" maxLength={4000} className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Submitting…" : "Submit for review"}
      </button>
      <FormStatus state={state} />
    </form>
  );
}

/** The decision on a version in review: the button pressed decides. */
export function DecisionForm({
  action,
  mayApprove,
}: {
  action: Action;
  mayApprove: boolean;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-3">
      <label className="block text-sm">
        Comment{" "}
        <span className="text-zinc-500">
          (needed to ask for changes or reject)
        </span>
        <textarea
          name="comment"
          rows={3}
          maxLength={4000}
          defaultValue={state.values?.text.comment}
          className={inputClass}
        />
      </label>
      <FormStatus state={state} />
      <div className="flex flex-wrap gap-2">
        {mayApprove ? (
          <button
            name="decision"
            value="approve"
            disabled={pending}
            className={buttonClass}
          >
            Approve
          </button>
        ) : null}
        <button
          name="decision"
          value="request_changes"
          disabled={pending}
          className={secondaryButtonClass}
        >
          Ask for changes
        </button>
        <button
          name="decision"
          value="reject"
          disabled={pending}
          className={dangerButtonClass}
        >
          Reject
        </button>
      </div>
    </form>
  );
}
