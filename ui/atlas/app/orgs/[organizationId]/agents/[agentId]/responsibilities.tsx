"use client";

import { useState, useTransition } from "react";

import { CloseIcon, FormError, PlusIcon } from "@aether-os/design";

import type { AgentPlacementRequest } from "@/lib/api/polis";
import type { FormState } from "@/lib/forms";

import { FIELD } from "./styles";

type Responsibility = AgentPlacementRequest["responsibilities"][number];
/** A row with an ID of its own, for React. */
type Row = Responsibility & { row: number };

const MAX = 20;
const CARD = "rounded-xl border border-zinc-200 px-5 py-4 dark:border-zinc-800";
const LINK =
  "text-sm font-medium text-violet-600 hover:text-violet-500 disabled:opacity-50 dark:text-violet-300";

/** What the agent is responsible for, and who answers for it; edited in place. */
export function Responsibilities({
  save,
  editable,
  responsibilities,
  persons,
}: {
  save: (change: Partial<AgentPlacementRequest>) => Promise<FormState>;
  editable: boolean;
  responsibilities: Responsibility[];
  persons: { id: string; name: string }[];
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const nameOf = new Map(persons.map(({ id, name }) => [id, name]));
  const blank = (row: number): Row => ({
    row,
    description: "",
    ownerPersonId: null,
  });

  if (rows === null) {
    return (
      <div className="space-y-4 px-6 pt-2 pb-6">
        {responsibilities.length === 0 ? (
          <p className="text-sm text-zinc-500">None written down yet.</p>
        ) : (
          <ul className="space-y-3">
            {responsibilities.map(({ description, ownerPersonId }, index) => (
              <li key={index} className={CARD}>
                <p className="text-zinc-900 dark:text-zinc-100">
                  {description}
                </p>
                <p className="mt-2 text-sm text-zinc-500">
                  {ownerPersonId
                    ? `Owner · ${nameOf.get(ownerPersonId) ?? "Someone"}`
                    : "No owner"}
                </p>
              </li>
            ))}
          </ul>
        )}
        {editable ? (
          <button
            type="button"
            className={LINK}
            onClick={() =>
              setRows(
                responsibilities.length > 0
                  ? responsibilities.map((responsibility, row) => ({
                      ...responsibility,
                      row,
                    }))
                  : [blank(0)],
              )
            }
          >
            {responsibilities.length > 0
              ? "Edit responsibilities"
              : "Add a responsibility"}
          </button>
        ) : null}
      </div>
    );
  }

  const close = () => {
    setRows(null);
    setError(undefined);
  };
  const change = (next: Row) =>
    setRows(rows.map((row) => (row.row === next.row ? next : row)));

  return (
    <form
      className="space-y-4 px-6 pt-2 pb-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (rows.some((row) => row.ownerPersonId && !row.description.trim())) {
          setError("Say what the owner is responsible for, or remove the row.");
          return;
        }
        startTransition(async () => {
          const result = await save({
            // Rows left empty are left out.
            responsibilities: rows
              .filter((row) => row.description.trim())
              .map(({ description, ownerPersonId }) => ({
                description: description.trim(),
                ownerPersonId,
              })),
          });
          if (result.error) setError(result.error);
          else close();
        });
      }}
    >
      <ul className="space-y-3">
        {rows.map((row, index) => (
          <li key={row.row} className={CARD}>
            <div className="flex items-start gap-2">
              <textarea
                aria-label={`Responsibility ${index + 1}`}
                value={row.description}
                onChange={(event) =>
                  change({ ...row, description: event.target.value })
                }
                rows={2}
                maxLength={500}
                placeholder="e.g. Accelerate delivery while preserving engineering standards."
                className={FIELD.replace("mt-2 ", "")}
              />
              <button
                type="button"
                aria-label={`Remove responsibility ${index + 1}`}
                onClick={() =>
                  setRows(rows.filter((other) => other.row !== row.row))
                }
                className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <CloseIcon width={16} height={16} />
              </button>
            </div>
            <label className="mt-3 block text-sm text-zinc-500">
              Owner
              <select
                value={row.ownerPersonId ?? ""}
                onChange={(event) =>
                  change({ ...row, ownerPersonId: event.target.value || null })
                }
                className={FIELD}
              >
                <option value="">No owner</option>
                {persons.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </li>
        ))}
      </ul>
      {rows.length < MAX ? (
        <button
          type="button"
          onClick={() =>
            setRows([
              ...rows,
              blank(Math.max(-1, ...rows.map((r) => r.row)) + 1),
            ])
          }
          className={`${LINK} inline-flex items-center gap-1.5`}
        >
          <PlusIcon width={14} height={14} />
          Add another
        </button>
      ) : null}
      <FormError error={error} />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={close}
          className="rounded-xl border border-zinc-300 px-5 py-2.5 text-sm font-medium hover:border-zinc-400 disabled:opacity-60 dark:border-zinc-700 dark:hover:border-zinc-500"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
