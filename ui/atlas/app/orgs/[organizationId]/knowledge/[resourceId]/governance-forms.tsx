"use client";

import { useActionState, useState } from "react";

import {
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

import type { FormState } from "@/lib/forms";
import { STEWARD_ROLES, type StewardRole } from "@/lib/governance";

import { FormStatus } from "../../../../components/form-status";

type Action = (state: FormState, form: FormData) => Promise<FormState>;
type Choice = { id: string; name: string };

/** Who answers for it, all at once: people of the organization, each with a role; at least one owner. */
export function StewardsForm({
  action,
  persons,
  initial,
}: {
  action: Action;
  persons: (Choice & { email: string })[];
  initial: { personId: string; role: StewardRole }[];
}) {
  const [state, run, pending] = useActionState(action, {});
  const [rows, setRows] = useState(
    initial.length ? initial : [{ personId: "", role: "owner" as StewardRole }],
  );
  const change = (index: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <form action={run} className="space-y-3 text-sm">
      <input type="hidden" name="stewards" value={JSON.stringify(rows)} />
      {rows.map((row, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <select
            aria-label={`Steward ${index + 1}`}
            value={row.personId}
            onChange={(event) =>
              change(index, { personId: event.target.value })
            }
            className={`${inputClass} mt-0 max-w-xs`}
          >
            <option value="">Choose a person</option>
            {persons.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name} ({person.email})
              </option>
            ))}
          </select>
          <select
            aria-label={`Steward ${index + 1}'s role`}
            value={row.role}
            onChange={(event) =>
              change(index, { role: event.target.value as StewardRole })
            }
            className={`${inputClass} mt-0 max-w-xs`}
          >
            {STEWARD_ROLES.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}: {role.hint}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setRows(rows.filter((_, at) => at !== index))}
            disabled={rows.length === 1}
            className={secondaryButtonClass}
          >
            Remove
          </button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            setRows([...rows, { personId: "", role: "maintainer" }])
          }
          className={secondaryButtonClass}
        >
          Add a steward
        </button>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save stewards"}
        </button>
      </div>
      <FormStatus state={state} />
    </form>
  );
}

/** Where it applies: departments, teams and projects; none is wherever its owner is. */
export function ScopesForm({
  action,
  groups,
  checked,
}: {
  action: Action;
  groups: {
    label: string;
    type: "department" | "team" | "project";
    choices: Choice[];
  }[];
  checked: string[];
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-4 text-sm">
      <div className="grid gap-4 sm:grid-cols-3">
        {groups.map(({ label, type, choices }) => (
          <fieldset key={type}>
            <legend className="mb-1 text-xs text-zinc-500">{label}</legend>
            {choices.length === 0 ? (
              <p className="text-zinc-400">None</p>
            ) : (
              choices.map((choice) => (
                <label
                  key={choice.id}
                  className="flex items-center gap-2 py-0.5"
                >
                  <input
                    type="checkbox"
                    name={`scope:${type}:${choice.id}`}
                    defaultChecked={checked.includes(`${type}:${choice.id}`)}
                  />
                  {choice.name}
                </label>
              ))
            )}
          </fieldset>
        ))}
      </div>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save where it applies"}
      </button>
      <FormStatus state={state} />
    </form>
  );
}

/** Archives it, with a reason for the record. */
export function ArchiveForm({
  action,
  title,
}: {
  action: Action;
  title: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form
      action={run}
      onSubmit={(event) => {
        if (
          !window.confirm(
            `Archive "${title}"? It stops being authoritative and agents can no longer find it. This can't be undone.`,
          )
        )
          event.preventDefault();
      }}
      className="space-y-3 text-sm"
    >
      <label className="block">
        Why{" "}
        <span className="text-zinc-500">(optional, kept in its record)</span>
        <input
          name="reason"
          maxLength={2000}
          placeholder="e.g. Replaced by the 2027 travel policy"
          className={inputClass}
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-red-300 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
      >
        {pending ? "Archiving…" : "Archive resource"}
      </button>
      <FormStatus state={state} />
    </form>
  );
}
