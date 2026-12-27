"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import type { NoticeFormState } from "./actions";

type Action = (
  state: NoticeFormState,
  form: FormData,
) => Promise<NoticeFormState>;

function Notice({ state }: { state: NoticeFormState }) {
  if (state.error) return <FormError error={state.error} />;
  return state.notice ? (
    <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
      {state.notice}
    </p>
  ) : null;
}

/** The organization's monthly limit: empty for none. */
export function BudgetForm({
  action,
  limit,
}: {
  action: Action;
  limit: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          Monthly limit (US dollars)
          <input
            key={limit}
            name="limit"
            inputMode="decimal"
            placeholder="No limit"
            defaultValue={state.limit ?? limit}
            className={`${inputClass} w-44`}
          />
        </label>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      <Notice state={state} />
    </form>
  );
}

/**
 * A provider key (a password field, never prefilled: keys are write only).
 * With `baseUrl` (a server the organization runs, Ollama) also its URL,
 * prefilled, and the key is optional.
 */
export function KeyForm({
  action,
  label,
  replacing,
  baseUrl,
}: {
  action: Action;
  label: string;
  replacing: boolean;
  /** Set (even to "") to ask for a server's URL. */
  baseUrl?: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-2">
      {baseUrl !== undefined ? (
        <label className="block text-sm">
          Server URL
          <input
            name="baseUrl"
            type="url"
            required
            defaultValue={baseUrl}
            placeholder="https://ollama.example.com"
            className={`${inputClass} font-mono`}
          />
        </label>
      ) : null}
      <label className="block text-sm">
        {label}
        <input
          name="apiKey"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={
            baseUrl !== undefined
              ? "Only if the server wants one"
              : replacing
                ? "Paste a new key to replace it"
                : "Paste the API key"
          }
          className={inputClass}
        />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : replacing ? "Replace" : "Save"}
      </button>
      <Notice state={state} />
    </form>
  );
}
