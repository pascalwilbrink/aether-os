"use client";

import { useActionState } from "react";

import { buttonClass, FormStatus, inputClass } from "@aether-os/harmonia";

import type { FormState } from "@/lib/forms";

import { ContentField } from "../../content-field";

/** A draft's text, and what changed in it. */
export function DraftForm({
  action,
  content,
  changeSummary,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  content: string;
  changeSummary: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-5">
      <label className="block text-sm">
        What changed <span className="text-zinc-500">(optional)</span>
        <input
          name="changeSummary"
          maxLength={500}
          defaultValue={state.values?.text.changeSummary ?? changeSummary}
          placeholder="Two reviewers for security changes"
          className={inputClass}
        />
      </label>
      <ContentField initial={content} />
      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save the draft"}
      </button>
    </form>
  );
}
