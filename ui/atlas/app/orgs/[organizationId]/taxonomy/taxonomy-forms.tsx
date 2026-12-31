"use client";

import { useActionState, useState, useTransition } from "react";

import {
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

import type { FormState } from "@/lib/forms";
import { FIELD_TYPES, keyFromLabel, type FieldRow } from "@/lib/taxonomy";

import { FormStatus } from "../../../components/form-status";

type Action = (state: FormState, form: FormData) => Promise<FormState>;
type Choice = { id: string; name: string };

/** A category: its name, what it's for, and its parent (top-level ones only). */
export function CategoryForm({
  action,
  parents,
  initial,
  submit,
}: {
  action: Action;
  parents: Choice[];
  initial?: {
    name: string;
    description: string | null;
    parentId: string | null;
  };
  submit: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  const text = state.values?.text;
  return (
    <form
      action={run}
      className="grid gap-3 text-sm sm:grid-cols-[1fr_1fr_auto] sm:items-end"
    >
      <label className="block">
        Name
        <input
          name="name"
          required
          maxLength={100}
          defaultValue={text?.name ?? initial?.name ?? ""}
          className={inputClass}
        />
      </label>
      <label className="block">
        Under
        <select
          name="parentId"
          defaultValue={text?.parentId ?? initial?.parentId ?? ""}
          className={inputClass}
        >
          <option value="">Nothing: a top-level category</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : submit}
      </button>
      <label className="block sm:col-span-3">
        What belongs in it <span className="text-zinc-500">(optional)</span>
        <input
          name="description"
          maxLength={500}
          defaultValue={text?.description ?? initial?.description ?? ""}
          className={inputClass}
        />
      </label>
      <div className="sm:col-span-3">
        <FormStatus state={state} />
      </div>
    </form>
  );
}

/** Deletes an empty category, after asking. */
export function DeleteCategoryButton({
  action,
  name,
}: {
  action: () => Promise<FormState>;
  name: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`Delete the category "${name}"?`)) return;
          start(async () => setError((await action()).error));
        }}
        className="text-sm text-red-700 hover:underline disabled:opacity-50 dark:text-red-300"
      >
        {pending ? "Deleting…" : "Delete"}
      </button>
      {error ? (
        <span role="alert" className="text-sm text-red-700 dark:text-red-300">
          {error}
        </span>
      ) : null}
    </span>
  );
}

const emptyRow = (): FieldRow => ({
  key: "",
  label: "",
  type: "text",
  required: false,
  options: "",
  description: "",
});

/** A kind's metadata fields, all at once; none removes its schema. */
export function SchemaForm({
  action,
  initial,
}: {
  action: Action;
  initial: FieldRow[];
}) {
  const [state, run, pending] = useActionState(action, {});
  const [rows, setRows] = useState<FieldRow[]>(
    initial.length ? initial : [emptyRow()],
  );
  const change = (index: number, patch: Partial<FieldRow>) =>
    setRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <form action={run} className="space-y-3 text-sm">
      <input type="hidden" name="fields" value={JSON.stringify(rows)} />
      {rows.map((row, index) => (
        <fieldset
          key={index}
          className="grid gap-2 rounded-xl border border-zinc-200 p-3 sm:grid-cols-4 dark:border-zinc-800"
        >
          <legend className="px-1 text-xs text-zinc-500">
            Field {index + 1}
          </legend>
          <label className="block">
            Label
            <input
              value={row.label}
              maxLength={100}
              onChange={(event) => change(index, { label: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block">
            Key
            <input
              value={row.key}
              placeholder={keyFromLabel(row.label) || "effectiveFrom"}
              maxLength={40}
              onChange={(event) => change(index, { key: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block">
            Type
            <select
              value={row.type}
              onChange={(event) => change(index, { type: event.target.value })}
              className={inputClass}
            >
              {FIELD_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 self-end py-2">
            <input
              type="checkbox"
              checked={row.required}
              onChange={(event) =>
                change(index, { required: event.target.checked })
              }
            />
            Required
          </label>
          {row.type === "select" ? (
            <label className="block sm:col-span-2">
              Choices{" "}
              <span className="text-zinc-500">(separated by commas)</span>
              <input
                value={row.options}
                onChange={(event) =>
                  change(index, { options: event.target.value })
                }
                className={inputClass}
              />
            </label>
          ) : null}
          <label
            className={`block ${row.type === "select" ? "sm:col-span-2" : "sm:col-span-3"}`}
          >
            Hint <span className="text-zinc-500">(optional)</span>
            <input
              value={row.description}
              maxLength={500}
              onChange={(event) =>
                change(index, { description: event.target.value })
              }
              className={inputClass}
            />
          </label>
          <div className="flex items-end justify-end sm:col-start-4">
            <button
              type="button"
              onClick={() => setRows(rows.filter((_, at) => at !== index))}
              className={secondaryButtonClass}
            >
              Remove
            </button>
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setRows([...rows, emptyRow()])}
          disabled={rows.length >= 30}
          className={secondaryButtonClass}
        >
          Add a field
        </button>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save fields"}
        </button>
      </div>
      <p className="text-xs text-zinc-500">
        Resources are checked against these fields when their metadata changes;
        saving none removes the kind&apos;s fields (what resources hold stays
        until they&apos;re next changed).
      </p>
      <FormStatus state={state} />
    </form>
  );
}

/** How a kind's versions are reviewed; Reset goes back to the defaults. */
export function ReviewRulesForm({
  action,
  initial,
  isDefault,
}: {
  action: Action;
  initial: {
    approvalsRequired: number;
    authorMayApprove: boolean;
    agentsMayDraft: boolean;
  };
  isDefault: boolean;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form
      action={run}
      className="grid gap-3 text-sm sm:grid-cols-[auto_1fr_1fr_auto] sm:items-end"
    >
      <label className="block">
        Approvals
        <select
          name="approvalsRequired"
          defaultValue={String(initial.approvalsRequired)}
          key={initial.approvalsRequired}
          className={inputClass}
        >
          <option value="0">None: published when submitted</option>
          <option value="1">One</option>
          <option value="2">Two</option>
          <option value="3">Three</option>
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          name="authorMayApprove"
          defaultChecked={initial.authorMayApprove}
        />
        The author may approve
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          name="agentsMayDraft"
          defaultChecked={initial.agentsMayDraft}
        />
        Agents may draft
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          name="intent"
          value="save"
          disabled={pending}
          className={buttonClass}
        >
          {pending ? "Saving…" : "Save"}
        </button>
        {isDefault ? null : (
          <button
            type="submit"
            name="intent"
            value="reset"
            disabled={pending}
            className={secondaryButtonClass}
          >
            Reset
          </button>
        )}
      </div>
      <div className="sm:col-span-4">
        <FormStatus state={state} />
      </div>
    </form>
  );
}
