"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import {
  type FormState,
  type ProjectRef,
  startComparisonAction,
} from "./actions";
import type { EvaluationChoices } from "./evaluation-form";

/**
 * Starts a comparison: one suite run against two versions of one agent at
 * once, judged case by case (../docs/skill-evolution.md).
 */
export function ComparisonForm({
  project,
  choices,
  idempotencyKey,
}: {
  project: ProjectRef;
  choices: EvaluationChoices;
  idempotencyKey: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    startComparisonAction.bind(null, project),
    {},
  );
  const start = state.values ?? {};
  const agents = choices.agents.filter((agent) => agent.versions.length > 1);
  const ready =
    choices.suites.length > 0 &&
    agents.length > 0 &&
    choices.serviceAccounts.length > 0;
  const versionSelect = (name: string, label: string, placeholder: string) => (
    <label className="block text-sm">
      {label}
      <select
        key={`${name}:${start[name]}`}
        name={name}
        required
        defaultValue={start[name] ?? ""}
        className={inputClass}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {agents.map((agent) => (
          <optgroup key={agent.id} label={agent.name}>
            {agent.versions.map((version) => (
              <option key={version.id} value={`${agent.id}@${version.id}`}>
                {agent.name} · version {version.version} ({version.status})
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      {ready ? null : (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          A comparison needs a suite with cases, an agent with two versions it
          can run (published, deprecated, or a draft on trial), and a service
          account with a role in this project.
        </p>
      )}
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Suite
          <select
            key={`suite:${start.suite}`}
            name="suite"
            required
            defaultValue={start.suite ?? ""}
            className={inputClass}
          >
            <option value="" disabled>
              Choose a suite
            </option>
            {choices.suites.map((suite) => (
              <option key={suite.id} value={suite.id}>
                {suite.name} (version {suite.latestVersion})
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Its tasks run as
          <select
            key={`account:${start.serviceAccountId}`}
            name="serviceAccountId"
            required
            defaultValue={start.serviceAccountId ?? ""}
            className={inputClass}
          >
            <option value="" disabled>
              Choose a service account
            </option>
            {choices.serviceAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        {versionSelect(
          "baselineVersion",
          "Compared against (the baseline)",
          "Choose a version, usually the published one",
        )}
        {versionSelect(
          "candidateVersion",
          "Version judged (the candidate)",
          "Choose another version of the same agent",
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            Repetitions
            <input
              name="repetitions"
              type="number"
              min={1}
              max={5}
              defaultValue={start.repetitions ?? "1"}
              className={inputClass}
            />
          </label>
          <label className="block text-sm">
            Cost limit <span className="text-zinc-500">($, both sides)</span>
            <input
              name="maxCostUsd"
              inputMode="decimal"
              defaultValue={start.maxCostUsd}
              placeholder="none"
              className={inputClass}
            />
          </label>
        </div>
      </div>
      <p className="text-xs text-zinc-500">
        Two evaluations, their tasks started case by case side by side. Once
        both finish, each case says which version did better and a test over the
        cases says whether the difference is clear (it takes at least 6 cases).
        At most 100 tasks per side; the cost limit is split between them.
      </p>
      <button
        type="submit"
        disabled={pending || !ready}
        className={buttonClass}
      >
        {pending ? "Starting…" : "Compare"}
      </button>
    </form>
  );
}
