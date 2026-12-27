"use client";

import { useActionState } from "react";

import { buttonClass, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";

import { FormStatus } from "../../../../../components/form-status";

/**
 * Applying a plan: the service account its setup task runs as (when it has
 * one: tasks never run as a person) and, for a plan with a project, a
 * repository to link to it, which the setup task then commits to.
 */
export function ApplyForm({
  action,
  accounts,
  repositories,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  accounts: { id: string; name: string }[] | null;
  repositories: { id: string; name: string }[] | null;
}) {
  const [state, run, pending] = useActionState(action, {});
  const value = (name: string) => state.values?.text[name] ?? "";
  return (
    <form
      key={JSON.stringify(state.values ?? null)}
      action={run}
      className="space-y-3"
    >
      {accounts ? (
        <label className="block text-sm">
          The setup task runs as
          <select
            name="serviceAccountId"
            required
            defaultValue={value("serviceAccountId")}
            className={inputClass}
          >
            <option value="">Choose a service account…</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-zinc-500">
            Applying the plan makes it an editor of the project, unless it has a
            role there already.
          </span>
        </label>
      ) : null}
      {repositories ? (
        <label className="block text-sm">
          Repository <span className="text-zinc-500">(optional)</span>
          <select
            name="repositoryId"
            defaultValue={value("repositoryId")}
            className={inputClass}
          >
            <option value="">
              None: the files stay in the project&apos;s files
            </option>
            {repositories.map((repository) => (
              <option key={repository.id} value={repository.id}>
                {repository.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Applying…" : "Apply the plan"}
      </button>
    </form>
  );
}
