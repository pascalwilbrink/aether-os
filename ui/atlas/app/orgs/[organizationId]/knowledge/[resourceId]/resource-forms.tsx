"use client";

import { useActionState, useState } from "react";

import {
  buttonClass,
  CloseIcon,
  dangerButtonClass,
  FormStatus,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/harmonia";

import type { KnowledgeSteward } from "@/lib/api/episteme";
import type { FormState } from "@/lib/forms";
import { STEWARD_ROLES, type ScopeGroup } from "@/lib/knowledge";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

/** Its title, what it's about and its tags: changed in place, not versioned. */
export function DetailsForm({
  action,
  initial,
}: {
  action: Action;
  initial: { title: string; description: string; tags: string };
}) {
  const [state, run, pending] = useActionState(action, {});
  const value = (name: keyof typeof initial) =>
    state.values?.text[name] ?? initial[name];
  return (
    <form action={run} className="space-y-4">
      <label className="block text-sm">
        Title
        <input
          name="title"
          required
          maxLength={200}
          defaultValue={value("title")}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        What it&apos;s about
        <textarea
          name="description"
          rows={2}
          maxLength={2000}
          defaultValue={value("description")}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        Tags
        <input
          name="tags"
          defaultValue={value("tags")}
          className={inputClass}
        />
      </label>
      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

/** Who answers for it, keeps it, reviews and approves it: a row each. */
export function StewardsForm({
  action,
  stewards,
  persons,
}: {
  action: Action;
  stewards: KnowledgeSteward[];
  persons: { id: string; name: string; signedUp: boolean }[];
}) {
  const [state, run, pending] = useActionState(action, {});
  const [rows, setRows] = useState(() =>
    stewards.map((steward, key) => ({ key, ...steward })),
  );
  const set = (key: number, change: Partial<KnowledgeSteward>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const waiting = rows
    .filter((row) => row.role === "approver")
    .flatMap((row) =>
      persons.filter((p) => p.id === row.personId && !p.signedUp),
    );

  return (
    <form action={run} className="space-y-3">
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.key} className="flex items-start gap-2">
            <select
              name="person"
              aria-label="Person"
              value={row.personId}
              onChange={(event) =>
                set(row.key, { personId: event.target.value })
              }
              className={inputClass}
            >
              {persons.some((p) => p.id === row.personId) ? null : (
                <option value={row.personId}>
                  {row.personId ? "Deleted person" : "Choose someone"}
                </option>
              )}
              {persons.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
            <select
              name="role"
              aria-label="Role"
              value={row.role}
              onChange={(event) =>
                set(row.key, {
                  role: event.target.value as KnowledgeSteward["role"],
                })
              }
              className={inputClass}
            >
              {STEWARD_ROLES.map((role) => (
                <option key={role.value} value={role.value}>
                  {role.label}: {role.hint}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Remove"
              onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
              className="mt-1 rounded-lg p-2.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <CloseIcon width={16} height={16} />
            </button>
          </li>
        ))}
      </ul>
      {waiting.length > 0 ? (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          {waiting.map((p) => p.name).join(" and ")} can&apos;t approve before
          signing up. With approvers named, only they can.
        </p>
      ) : null}
      <FormStatus state={state} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() =>
            setRows([
              ...rows,
              {
                key: Math.max(-1, ...rows.map((row) => row.key)) + 1,
                personId: "",
                role: "reviewer",
              },
            ])
          }
          className={secondaryButtonClass}
        >
          Add someone
        </button>
      </div>
    </form>
  );
}

/** The departments, teams and projects it's for; none is wherever its owner is. */
export function ScopesForm({
  action,
  groups,
  chosen,
}: {
  action: Action;
  groups: ScopeGroup[];
  chosen: string[];
}) {
  const [state, run, pending] = useActionState(action, {});
  const [checked, setChecked] = useState(() => new Set(chosen));
  return (
    <form action={run} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-3">
        {groups.map((group) => (
          <fieldset key={group.label} className="space-y-2 text-sm">
            <legend className="mb-2 font-medium">{group.label}</legend>
            {group.options.map((option) => (
              <label key={option.value} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="scope"
                  value={option.value}
                  checked={checked.has(option.value)}
                  onChange={(event) => {
                    const next = new Set(checked);
                    if (event.target.checked) next.add(option.value);
                    else next.delete(option.value);
                    setChecked(next);
                  }}
                  className="accent-violet-600"
                />
                {option.label}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

/** Withdraws it from use, for good; with why, for the record. */
export function ArchiveForm({ action }: { action: Action }) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form
      action={run}
      onSubmit={(event) => {
        if (
          !window.confirm(
            "Archive it? Agents no longer find it, and it can't be brought back.",
          )
        )
          event.preventDefault();
      }}
      className="flex flex-wrap items-end gap-3"
    >
      <label className="block min-w-60 flex-1 text-sm">
        Why <span className="text-zinc-500">(optional)</span>
        <input name="reason" maxLength={2000} className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className={dangerButtonClass}>
        {pending ? "Archiving…" : "Archive"}
      </button>
      <FormStatus state={state} />
    </form>
  );
}
