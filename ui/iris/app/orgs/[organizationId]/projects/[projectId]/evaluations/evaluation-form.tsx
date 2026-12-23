"use client";

import Link from "next/link";
import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import {
  type FormState,
  type ProjectRef,
  startEvaluationAction,
} from "./actions";

/** What the form offers: each from the page's lists. */
export interface EvaluationChoices {
  suites: { id: string; name: string; latestVersion: number }[];
  /** Each active agent's published and deprecated versions. */
  agents: {
    id: string;
    name: string;
    versions: { id: string; version: number; status: string }[];
  }[];
  serviceAccounts: { id: string; name: string }[];
}

/** Starts an evaluation: a suite (its latest version), an agent version, who its tasks run as, how often. */
export function EvaluationForm({
  project,
  choices,
  idempotencyKey,
  preselected = {},
}: {
  project: ProjectRef;
  choices: EvaluationChoices;
  idempotencyKey: string;
  /** From the URL: a suite or agent version to start with. */
  preselected?: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    startEvaluationAction.bind(null, project),
    {},
  );
  const start = state.values ?? preselected;
  const settings = `/orgs/${project.organizationId}/projects/${project.projectId}/settings`;
  const missing =
    choices.suites.length === 0
      ? "a suite with cases"
      : choices.agents.length === 0
        ? "an agent with a published version"
        : choices.serviceAccounts.length === 0
          ? "a service account with a role in this project"
          : null;
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      {missing ? (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          An evaluation needs {missing}.{" "}
          {choices.suites.length === 0 ? (
            <Link
              href={`/orgs/${project.organizationId}/suites`}
              className="underline"
            >
              Write a suite
            </Link>
          ) : choices.serviceAccounts.length === 0 ? (
            <Link href={settings} className="underline">
              Give one a role
            </Link>
          ) : null}
        </p>
      ) : null}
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
          Agent version
          <select
            key={`agent:${start.agentVersion}`}
            name="agentVersion"
            required
            defaultValue={start.agentVersion ?? ""}
            className={inputClass}
          >
            <option value="" disabled>
              Choose an agent version
            </option>
            {choices.agents.map((agent) => (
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
            Cost limit <span className="text-zinc-500">($, optional)</span>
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
        One task per case and repetition, in this project, without review; their
        model calls count against the project&apos;s budgets. At most 100 tasks.
        A cost limit cancels the rest once it&apos;s reached (checked about
        every minute).
      </p>
      <button
        type="submit"
        disabled={pending || missing !== null}
        className={buttonClass}
      >
        {pending ? "Starting…" : "Start evaluation"}
      </button>
    </form>
  );
}
