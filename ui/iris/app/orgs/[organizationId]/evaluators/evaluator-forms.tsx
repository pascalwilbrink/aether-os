"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import type { ModelGroup } from "@/lib/agents";

import {
  type EvaluatorRef,
  type FormState,
  createEvaluatorAction,
  createEvaluatorVersionAction,
} from "./actions";

/** A name and what it's for; then on to its first version. */
export function NewEvaluatorForm({
  organizationId,
}: {
  organizationId: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createEvaluatorAction.bind(null, organizationId),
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
        What it judges <span className="text-zinc-500">(optional)</span>
        <textarea
          name="description"
          rows={2}
          defaultValue={start.description}
          className={inputClass}
        />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create evaluator"}
      </button>
    </form>
  );
}

/** The next version: rubric, the judge's model and settings, the pass threshold. */
export function EvaluatorVersionForm({
  evaluator,
  start: initial,
  groups,
  unavailable,
}: {
  evaluator: EvaluatorRef;
  start: Record<string, string>;
  /** The catalogue's active models by provider (`modelChoices`). */
  groups: ModelGroup[];
  /** The starting version's model, when it can't be chosen any more. */
  unavailable: string | null;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createEvaluatorVersionAction.bind(null, evaluator),
    {},
  );
  const start = state.values ?? initial;
  return (
    <form action={action} className="space-y-3">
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
        Rubric{" "}
        <span className="text-zinc-500">
          (how the judge scores a criterion from 0 to 1; it gets the criterion,
          the task&apos;s brief and its results)
        </span>
        <textarea
          name="rubric"
          required
          rows={10}
          maxLength={20000}
          defaultValue={start.rubric}
          className={`${inputClass} font-mono text-sm`}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block text-sm sm:col-span-4">
          The judge&apos;s model
          <select
            key={start.model}
            name="model"
            required
            defaultValue={unavailable ? "" : start.model}
            disabled={groups.length === 0}
            className={inputClass}
          >
            <option value="" disabled>
              Choose a model
            </option>
            {groups.map((group) => (
              <optgroup key={group.provider} label={group.label}>
                {group.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {unavailable ? (
            <span className="mt-1 block text-xs text-amber-700 dark:text-amber-300">
              {unavailable} is no longer available: choose another model.
            </span>
          ) : null}
        </label>
        <label className="block text-sm">
          Temperature
          <input
            name="temperature"
            inputMode="decimal"
            defaultValue={start.temperature}
            placeholder="model default"
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Max tokens
          <input
            name="maxTokens"
            inputMode="numeric"
            defaultValue={start.maxTokens}
            placeholder="model default"
            className={inputClass}
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          Passes at a score of at least
          <input
            name="passThreshold"
            inputMode="decimal"
            defaultValue={start.passThreshold}
            className={inputClass}
          />
        </label>
      </div>
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save version"}
        </button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="publish" defaultChecked /> Publish it
          (new judge checks use it)
        </label>
      </div>
    </form>
  );
}
