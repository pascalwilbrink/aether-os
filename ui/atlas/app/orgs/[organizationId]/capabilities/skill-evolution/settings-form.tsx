"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import type { SkillEvolutionSettings } from "@/lib/api/agora";
import type { FormState } from "@/lib/forms";
import { BARS } from "@/lib/skill-evolution";

type Action = (state: FormState, form: FormData) => Promise<FormState>;
type Choice = { id: string; name: string };

/** Skill evolution's settings: on or off, where, as whom, the curator's template and the bar. */
export function SettingsForm({
  action,
  settings,
  projects,
  serviceAccounts,
  templates,
}: {
  action: Action;
  settings: SkillEvolutionSettings;
  projects: Choice[];
  serviceAccounts: Choice[];
  /** The learning project's task templates; null before one is saved or when unavailable. */
  templates: Choice[] | null;
}) {
  const [state, run, pending] = useActionState(action, {});
  const text = state.values?.text;
  const start = {
    enabled: text ? text.enabled === "on" : settings.enabled,
    projectId: text?.projectId ?? settings.projectId ?? "",
    serviceAccountId: text?.serviceAccountId ?? settings.serviceAccountId ?? "",
    curatorTemplateId:
      text?.curatorTemplateId ?? settings.curatorTemplateId ?? "",
    bar: text?.bar ?? settings.bar,
    repetitions: text?.repetitions ?? String(settings.repetitions),
    maxRevisions: text?.maxRevisions ?? String(settings.maxRevisions),
    maxEvaluationCostUsd:
      text?.maxEvaluationCostUsd ?? settings.maxEvaluationCostUsd ?? "",
  };
  return (
    <form action={run} className="space-y-4 px-6 pb-6">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={start.enabled} />
        Skill evolution is on: candidates are evaluated and the curator can be
        asked to extract skills
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          Learning project
          <select
            key={start.projectId}
            name="projectId"
            defaultValue={start.projectId}
            className={inputClass}
          >
            <option value="">None</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Runs as (a service account with a role there)
          <select
            key={start.serviceAccountId}
            name="serviceAccountId"
            defaultValue={start.serviceAccountId}
            className={inputClass}
          >
            <option value="">None</option>
            {serviceAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm sm:col-span-2">
          The curator&apos;s task template
          {templates === null ? (
            <>
              <input
                type="hidden"
                name="curatorTemplateId"
                value={start.curatorTemplateId}
              />
              <span className="mt-1 block text-zinc-500">
                Save the learning project first, then choose its template (the
                skill-curator kit&apos;s Skill extraction).
              </span>
            </>
          ) : (
            <select
              key={start.curatorTemplateId}
              name="curatorTemplateId"
              defaultValue={start.curatorTemplateId}
              className={inputClass}
            >
              <option value="">None: candidates only by hand</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          )}
        </label>
        <label className="block text-sm sm:col-span-2">
          A candidate is ready when it is
          <select
            key={start.bar}
            name="bar"
            defaultValue={start.bar}
            className={inputClass}
          >
            {BARS.map((bar) => (
              <option key={bar.value} value={bar.value}>
                {bar.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Repetitions per case
          <input
            name="repetitions"
            type="number"
            min={1}
            max={5}
            defaultValue={start.repetitions}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Revisions at most
          <input
            name="maxRevisions"
            type="number"
            min={1}
            max={10}
            defaultValue={start.maxRevisions}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Evaluation cost limit (dollars, per candidate)
          <input
            name="maxEvaluationCostUsd"
            inputMode="decimal"
            placeholder="No limit"
            defaultValue={start.maxEvaluationCostUsd}
            className={inputClass}
          />
        </label>
      </div>
      {state.error ? <FormError error={state.error} /> : null}
      {state.saved ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-400"
        >
          Saved.
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
