"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";
import { NEW_REPOSITORY } from "@/lib/kits";

import { FormStatus } from "../../../../../components/form-status";

/**
 * Applying a plan: the service account its setup task runs as (when it has
 * one: tasks never run as a person) and, for a plan with a project, a
 * repository to link to it, which the setup task then commits to: one the
 * installations cover, or a new one Proxenos creates on GitHub in an
 * installation's organization (`NEW_REPOSITORY`).
 */
export function ApplyForm({
  action,
  accounts,
  repositories,
  installations,
  defaultName,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  accounts: { id: string; name: string }[] | null;
  repositories: { id: string; name: string }[] | null;
  /** Active installations on GitHub organizations, where repositories can be made. */
  installations: { id: string; name: string }[];
  /** The new repository's name to start from: the project's slug. */
  defaultName: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  const value = (name: string) => state.values?.text[name] ?? "";
  const [choice, setChoice] = useState(value("repositoryId"));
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
            value={choice}
            onChange={(event) => setChoice(event.target.value)}
            className={inputClass}
          >
            <option value="">
              None: the files stay in the project&apos;s files
            </option>
            {installations.length > 0 ? (
              <option value={NEW_REPOSITORY}>
                A new repository on GitHub…
              </option>
            ) : null}
            {repositories.map((repository) => (
              <option key={repository.id} value={repository.id}>
                {repository.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {repositories && choice === NEW_REPOSITORY ? (
        <fieldset className="space-y-3 rounded-md border border-zinc-200 p-3 dark:border-zinc-800">
          <label className="block text-sm">
            In the GitHub organization
            <select
              name="newRepositoryInstallationId"
              required
              defaultValue={
                value("newRepositoryInstallationId") || installations[0]?.id
              }
              className={inputClass}
            >
              {installations.map((installation) => (
                <option key={installation.id} value={installation.id}>
                  {installation.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Name
            <input
              name="newRepositoryName"
              required
              maxLength={100}
              pattern="[A-Za-z0-9._\-]+"
              defaultValue={value("newRepositoryName") || defaultName}
              className={inputClass}
            />
            <span className="text-xs text-zinc-500">
              Letters, digits, dots, dashes and underscores. GitHub makes it
              with a first commit; the setup task commits its files on a branch
              and opens a pull request.
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="newRepositoryPrivate"
              defaultChecked={
                state.values ? value("newRepositoryPrivate") === "on" : true
              }
              className="mt-1"
            />
            <span>Private</span>
          </label>
        </fieldset>
      ) : null}
      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Applying…" : "Apply the plan"}
      </button>
    </form>
  );
}
