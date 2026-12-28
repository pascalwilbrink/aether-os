"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import {
  type FormState,
  type SuiteRef,
  createSuiteAction,
  createSuiteFromTasksAction,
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

/** A new version whose cases are finished tasks' briefs, read from Hephaestus. */
export function SuiteFromTasksForm({ suite }: { suite: SuiteRef }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createSuiteFromTasksAction.bind(null, suite),
    {},
  );
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      {state.notice ? (
        <div
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-300"
        >
          <p>{state.notice}</p>
          {state.details && state.details.length > 0 ? (
            <ul className="mt-1 list-disc pl-5 text-zinc-600 dark:text-zinc-400">
              {state.details.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <label className="block text-sm">
        Tasks{" "}
        <span className="text-zinc-500">
          (their IDs or task pages&apos; addresses, at most 100: each finished
          task becomes a case with its brief and its checks, without the
          reviewer&apos;s; tasks that started from files, a repository, a
          scaffold, pinned knowledge or text from outside are skipped)
        </span>
        <textarea
          name="taskIds"
          required
          rows={5}
          defaultValue={state.values?.taskIds ?? ""}
          spellCheck={false}
          className={`${inputClass} font-mono text-xs`}
        />
      </label>
      <label className="block text-sm">
        Never these{" "}
        <span className="text-zinc-500">
          (tasks a skill was learned from: a case made from one is dropped)
        </span>
        <textarea
          name="exclude"
          rows={2}
          defaultValue={state.values?.exclude ?? ""}
          spellCheck={false}
          className={`${inputClass} font-mono text-xs`}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="keepCases"
          defaultChecked={state.values ? state.values.keepCases === "on" : true}
        />
        Keep the latest version&apos;s cases
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Reading the tasks…" : "Save version from tasks"}
      </button>
    </form>
  );
}
