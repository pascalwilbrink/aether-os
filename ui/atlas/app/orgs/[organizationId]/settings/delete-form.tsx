"use client";

import { useActionState, useState } from "react";

import { FormError, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";
import { confirmsSlug } from "@/lib/organization-deletion";

/**
 * Asking for the organization to be deleted (owners): its slug typed again
 * before the button works. Polis keeps it for the grace period, in which an
 * owner can still keep it.
 */
export function DeleteOrganizationForm({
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
        The organization stops taking changes at once: every service refuses
        them, and only its owners can still sign in to it, here. After a grace
        period (30 days, unless the platform&apos;s operators chose another)
        it&apos;s deleted for good, with its projects, agents, tasks, work,
        knowledge, files, keys and everything else Aether-os keeps for it, in
        every service. Until then an owner can keep it. Its members&apos;
        accounts stay: they&apos;re people, not the organization&apos;s.
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        An export is the only copy of its data the organization will have:{" "}
        <a
          href="#export"
          className="text-zinc-900 underline underline-offset-2 dark:text-zinc-100"
        >
          export it first
        </a>{" "}
        if you want to keep it.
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
      {state.reauthenticate ? (
        <a
          href={state.reauthenticate}
          className="inline-block rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          Confirm it&apos;s you
        </a>
      ) : null}
      <button
        type="submit"
        disabled={pending || !confirmsSlug(typed, slug)}
        className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
      >
        {pending ? "Deleting…" : "Delete this organization"}
      </button>
    </form>
  );
}
