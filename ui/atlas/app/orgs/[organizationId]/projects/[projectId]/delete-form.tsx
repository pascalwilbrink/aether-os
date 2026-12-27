"use client";

import { useActionState, useState } from "react";

import { FormError, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";

/**
 * Deleting an archived project for good: its slug typed again before the
 * button works (Polis checks it's archived; every service then deletes what
 * it keeps for the project).
 */
export function DeleteProjectForm({
  action,
  slug,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  slug: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  const [typed, setTyped] = useState("");
  return (
    <form action={run} className="space-y-3">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Deleting it removes its tasks, work, knowledge, files, automations and
        everything else Aether-os keeps for it, in every service. Its
        repositories&apos; branches and pull requests stay on GitHub. This
        can&apos;t be undone.
      </p>
      <label className="block text-sm">
        Type <span className="font-mono font-semibold">{slug}</span> to confirm
        <input
          name="confirmSlug"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          className={inputClass}
        />
      </label>
      <FormError error={state.error} />
      <button
        type="submit"
        disabled={pending || typed.trim() !== slug}
        className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
      >
        {pending ? "Deleting…" : "Delete project"}
      </button>
    </form>
  );
}
