"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";

/** Offers the item to another organization, by its ID. */
export function ShareForm({
  action,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="flex flex-wrap items-end gap-2">
      <label className="block min-w-72 flex-1 text-sm">
        Offer it to an organization
        <input
          name="organizationId"
          required
          placeholder="The organization's ID"
          defaultValue={
            state.saved ? "" : (state.values?.text.organizationId ?? "")
          }
          key={state.saved ? "sent" : "editing"}
          className={`${inputClass} font-mono`}
        />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Offering…" : "Offer"}
      </button>
      <div className="basis-full">
        <FormError error={state.error} />
        {state.saved ? (
          <p className="text-sm text-zinc-500">
            Offered: it&apos;s theirs once their owners or admins accept it.
          </p>
        ) : null}
      </div>
    </form>
  );
}
