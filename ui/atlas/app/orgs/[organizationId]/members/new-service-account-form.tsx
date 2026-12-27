"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";

/** A new service account and its organization role. */
export function NewServiceAccountForm({
  action,
  roles,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  roles: { role: string; label: string; hint: string }[];
}) {
  const [state, run, pending] = useActionState(action, {});
  const typed = state.values?.text;
  return (
    <form action={run} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm">
          Name
          <input
            name="name"
            required
            maxLength={200}
            placeholder="e.g. task-runner"
            defaultValue={typed?.name}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Description
          <input
            name="description"
            maxLength={2000}
            placeholder="What it's for"
            defaultValue={typed?.description}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Role
          <select
            // Keyed: a form reset doesn't move a select to a new defaultValue.
            key={typed?.role}
            name="role"
            defaultValue={typed?.role ?? "member"}
            className={inputClass}
          >
            {roles.map(({ role, label, hint }) => (
              <option key={role} value={role} title={hint}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create service account"}
      </button>
      <FormError error={state.error} />
      {state.saved ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-400"
        >
          Created. Give it a role in a project to run tasks there.
        </p>
      ) : null}
    </form>
  );
}
