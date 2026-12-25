"use client";

import { useState, useTransition } from "react";

import { secondaryButtonClass } from "@aether-os/design";

import type { ReindexState } from "./actions";

/** A button that asks Seshat to index again, then says what came of it. */
export function ReindexButton({
  action,
  label,
  confirm,
}: {
  action: () => Promise<ReindexState>;
  label: string;
  /** Asked first, when set. */
  confirm?: string;
}) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<ReindexState>({});
  return (
    <span className="inline-flex flex-wrap items-center gap-3 text-sm">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          start(async () => setState(await action()));
        }}
        className={secondaryButtonClass}
      >
        {pending ? "Asking…" : label}
      </button>
      {state.error ? (
        <span role="alert" className="text-red-700 dark:text-red-300">
          {state.error}
        </span>
      ) : state.message ? (
        <span role="status" className="text-emerald-700 dark:text-emerald-400">
          {state.message}
        </span>
      ) : null}
    </span>
  );
}
