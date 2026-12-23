"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import {
  type FormState,
  type SuiteRef,
  createSuiteAction,
  createSuiteVersionAction,
} from "./actions";

/** A name and what it's for; then on to its first version. */
export function NewSuiteForm({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createSuiteAction.bind(null, organizationId),
    {},
  );
  const start = state.values ?? {};
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      <label className="block text-sm">
        Name
        <input
          name="name"
          required
          maxLength={200}
          defaultValue={start.name}
          placeholder="Release notes"
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        What it measures <span className="text-zinc-500">(optional)</span>
        <textarea
          name="description"
          rows={2}
          defaultValue={start.description}
          className={inputClass}
        />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create suite"}
      </button>
    </form>
  );
}

/** The next version's cases, as JSON (a list of task briefs with their criteria). */
export function SuiteVersionForm({
  suite,
  cases,
}: {
  suite: SuiteRef;
  /** The latest version's cases (or a first one's), as JSON. */
  cases: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createSuiteVersionAction.bind(null, suite),
    {},
  );
  const start = state.values?.cases ?? cases;
  return (
    <form key={start} action={action} className="space-y-3">
      <FormError error={state.error} />
      {state.notice ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-300"
        >
          {state.notice}
        </p>
      ) : null}
      <label className="block text-sm">
        Cases{" "}
        <span className="text-zinc-500">
          (JSON: each a <code>key</code>, <code>title</code>,{" "}
          <code>description</code> and <code>acceptanceCriteria</code>, with
          optional <code>expectedOutcome</code>, <code>requirements</code>,{" "}
          <code>constraints</code> and <code>deliverables</code>, as on a task;
          checks are <code>command</code>, <code>artifact</code> or{" "}
          <code>judge</code>; at most 100 cases)
        </span>
        <textarea
          name="cases"
          required
          rows={20}
          defaultValue={start}
          spellCheck={false}
          className={`${inputClass} font-mono text-xs`}
        />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save version"}
      </button>
    </form>
  );
}
