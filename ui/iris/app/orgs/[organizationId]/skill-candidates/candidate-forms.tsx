"use client";

import { useActionState } from "react";

import type { ActionState } from "@/app/components/action-forms";
import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;

/** Approve, with a comment, and the acknowledgement when the evaluation didn't complete. */
export function ApproveForm({
  action,
  acknowledge,
}: {
  action: Action;
  acknowledge: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-2">
      <label className="block text-sm">
        Comment <span className="text-zinc-500">(optional)</span>
        <input name="comment" maxLength={2000} className={inputClass} />
      </label>
      {acknowledge ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="acknowledgeUnevaluated" required />
          <span>
            I approve it without a complete evaluation: nothing showed it does
            no harm.
          </span>
        </label>
      ) : null}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Approving…" : "Approve and publish"}
      </button>
      <p className="text-xs text-zinc-500">
        Publishes the skill version and drafts agent versions that use it;
        people publish those.
      </p>
      <FormError error={state.error} />
    </form>
  );
}

/** Request changes: a comment per paragraph, `SKILL.md:3:` for a file and line. */
export function RequestChangesForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-2">
      <label className="block text-sm">
        What should change{" "}
        <span className="text-zinc-500">
          (a comment per paragraph; start one with SKILL.md:3: for a file and
          line)
        </span>
        <textarea name="comments" rows={4} required className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Sending back…" : "Request changes"}
      </button>
      <FormError error={state.error} />
    </form>
  );
}

/** Reject, with an optional comment. */
export function RejectForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!confirm("Reject this candidate? It can't be revised afterwards."))
          event.preventDefault();
      }}
      className="space-y-2"
    >
      <label className="block text-sm">
        Why <span className="text-zinc-500">(optional)</span>
        <input name="comment" maxLength={2000} className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Rejecting…" : "Reject"}
      </button>
      <FormError error={state.error} />
    </form>
  );
}
