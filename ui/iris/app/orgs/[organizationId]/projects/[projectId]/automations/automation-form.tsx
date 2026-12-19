"use client";

import { useActionState, useState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/harmonia";
import {
  KnowledgePicker,
  type KnowledgeOption,
} from "@/app/components/knowledge-picker";
import {
  CONCURRENCY_POLICIES,
  EVENTS,
  FIELDS,
  FORM_TRIGGERS,
  PERMISSIONS,
  WORK_FIELDS,
  concurrencyKeyFor,
  type AutomationFields,
  type FormTrigger,
} from "@/lib/automations";

import type { FormState } from "../actions";

interface Option {
  id: string;
  name: string;
}

export interface AutomationOptions {
  agents: Option[];
  serviceAccounts: Option[];
  templates: Option[];
  /** The project's repository links. */
  repositories: Option[];
  /** The project's accepted knowledge (Seshat), to pin on its tasks. */
  knowledge: KnowledgeOption[];
}

/**
 * An automation's trigger and the task it starts, for a new one or to
 * change one: a GitHub issue event (the task's text can use the event's
 * fields), or an agent made responsible for work in Ergon (the task is the
 * work item's).
 */
export function AutomationForm({
  action,
  defaults,
  options,
  submitLabel,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  defaults: AutomationFields;
  options: AutomationOptions;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.values ?? defaults;
  const [kind, setKind] = useState(
    values.kind === "template" ? "template" : "task",
  );
  const [trigger, setTrigger] = useState<FormTrigger>(
    values.trigger === "ergon.work-assigned"
      ? "ergon.work-assigned"
      : "github.issue",
  );
  const work = trigger === "ergon.work-assigned";
  const select = (
    name: string,
    choices: { value: string; label: string }[],
    emptyLabel?: string,
  ) => (
    // Keyed: a form reset doesn't move a select to a new defaultValue.
    <select
      key={`${name}:${values[name]}`}
      name={name}
      defaultValue={values[name] ?? ""}
      className={inputClass}
    >
      {emptyLabel !== undefined ? <option value="">{emptyLabel}</option> : null}
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  );
  const checkbox = (name: string, label: React.ReactNode, value = "on") => (
    <label className="flex items-center gap-2 text-sm">
      <input
        key={`${name}:${values[name]}`}
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={values[name] === value}
      />{" "}
      {label}
    </label>
  );
  const options_ = (list: Option[]) =>
    list.map(({ id, name }) => ({ value: id, label: name }));

  return (
    <form action={formAction} className="space-y-6">
      <FormError error={state.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Name
          <input
            name="name"
            required
            maxLength={200}
            defaultValue={values.name}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Description <span className="text-zinc-500">(optional)</span>
          <input
            name="description"
            maxLength={2000}
            defaultValue={values.description}
            className={inputClass}
          />
        </label>
      </div>

      <fieldset className="space-y-3">
        <legend className="font-medium">When</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {FORM_TRIGGERS.map(({ value, label }) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="trigger"
                value={value}
                checked={trigger === value}
                onChange={() => setTrigger(value)}
              />
              {label}
            </label>
          ))}
        </div>
        {work ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              Agent
              {select(
                "workAgentId",
                options_(options.agents),
                "Any agent made responsible",
              )}
            </label>
            <label className="block text-sm">
              Repository its tasks work in
              {select(
                "repositoryLinkId",
                options_(options.repositories),
                "None",
              )}
            </label>
            <p className="text-xs text-zinc-500 sm:col-span-2">
              When an agent is made responsible for a work item of this project
              (on the work item&apos;s page), the agent starts a task with the
              work item&apos;s brief. Done or cancelled work is skipped.
            </p>
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                Event
                {select(
                  "event",
                  EVENTS.map(({ value, label }) => ({ value, label })),
                )}
              </label>
              <label className="block text-sm">
                Repository
                {select(
                  "repositoryLinkId",
                  options_(options.repositories),
                  "Any repository linked to the project",
                )}
              </label>
              <label className="block text-sm">
                Label <span className="text-zinc-500">(optional)</span>
                <input
                  name="label"
                  maxLength={100}
                  defaultValue={values.label}
                  className={inputClass}
                />
                <span className="mt-1 block text-xs text-zinc-500">
                  For “labelled”, the label added; otherwise one the issue must
                  have.
                </span>
              </label>
              <label className="block text-sm">
                Who may fire it (their role on the repository)
                {select(
                  "minimumPermission",
                  PERMISSIONS.map(({ value, label }) => ({ value, label })),
                )}
                <span className="mt-1 block text-xs text-zinc-500">
                  Issues are written by whoever opens them and reach the agent:
                  keep this at write unless a label only maintainers can add
                  guards it.
                </span>
              </label>
            </div>
            {checkbox(
              "includePullRequests",
              "Also pull requests' conversations",
            )}
            {checkbox(
              "includeAetherOs",
              "Also what Aether-os's own bot does (it could fire itself again)",
            )}
          </>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-medium">Start a task</legend>
        {work ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            The work item&apos;s: its title, description, requirements, expected
            outcome, constraints and acceptance criteria, run by the agent made
            responsible.
          </p>
        ) : (
          <>
            <div className="flex gap-4 text-sm">
              {(["task", "template"] as const).map((value) => (
                <label key={value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="kind"
                    value={value}
                    checked={kind === value}
                    onChange={() => setKind(value)}
                  />
                  {value === "task" ? "Written here" : "From a template"}
                </label>
              ))}
            </div>
            {kind === "task" ? (
              options.agents.length === 0 ? (
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  A task needs an agent with a published version: create one
                  under Agents, on the organization&apos;s page.
                </p>
              ) : (
                <>
                  <label className="block text-sm">
                    Agent
                    {select("agentId", options_(options.agents))}
                  </label>
                  <label className="block text-sm">
                    Title
                    <input
                      name="title"
                      maxLength={200}
                      defaultValue={values.title}
                      className={inputClass}
                    />
                  </label>
                  <label className="block text-sm">
                    Instructions
                    <textarea
                      name="instructions"
                      rows={4}
                      defaultValue={values.instructions}
                      className={inputClass}
                    />
                  </label>
                </>
              )
            ) : options.templates.length === 0 ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                No task templates for this project yet.
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm">
                    Template
                    {select("templateId", options_(options.templates))}
                  </label>
                  <label className="block text-sm">
                    Version{" "}
                    <span className="text-zinc-500">
                      (empty: the latest when it fires)
                    </span>
                    <input
                      name="templateVersion"
                      inputMode="numeric"
                      defaultValue={values.templateVersion}
                      className={`${inputClass} w-32`}
                    />
                  </label>
                </div>
                <label className="block text-sm">
                  Inputs{" "}
                  <span className="text-zinc-500">
                    (one name=value per line)
                  </span>
                  <textarea
                    name="inputs"
                    rows={3}
                    defaultValue={values.inputs}
                    placeholder="issue={{issue.url}}"
                    className={`${inputClass} font-mono`}
                  />
                </label>
              </>
            )}
            <p className="text-xs text-zinc-500">
              The text can use{" "}
              {FIELDS.map((field) => `{{${field}}}`).join(", ")}.
            </p>
          </>
        )}
        {defaults.account === "own" ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Runs as its own service account, made for it.
          </p>
        ) : (
          <label className="block text-sm">
            Runs as
            {select(
              "serviceAccountId",
              options_(options.serviceAccounts),
              defaults.account === "named"
                ? undefined
                : "Its own service account (made for it)",
            )}
            {defaults.account === "named" ? null : (
              <span className="mt-1 block text-xs text-zinc-500">
                Its own can work in this project only, and is disabled when the
                automation is archived.
              </span>
            )}
          </label>
        )}
        {work
          ? null
          : checkbox(
              "workInRepository",
              "Works in the issue's repository (its commits come back as a pull request)",
            )}
        {checkbox("review", "Everything it produces needs approval", "all")}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Reviewed by <span className="text-zinc-500">(optional)</span>
            {select(
              "reviewAgentId",
              options_(options.agents),
              "Nobody before the person",
            )}
            <span className="text-xs text-zinc-500">
              An agent that looks at the result before you do, and sends back
              what&apos;s wrong. It never approves, and never reviews its own
              work.
            </span>
          </label>
          <label className="block text-sm">
            It may send work back
            {select("reviewMaxRounds", [
              { value: "1", label: "Once" },
              { value: "2", label: "Twice" },
              { value: "3", label: "3 times" },
              { value: "4", label: "4 times" },
              { value: "5", label: "5 times" },
            ])}
            <span className="text-xs text-zinc-500">
              After that, you get the result with what&apos;s still open.
            </span>
          </label>
        </div>
        <KnowledgePicker
          knowledge={options.knowledge}
          checked={(values.context ?? "").split(",")}
          hint="Pinned on every task it starts, at that day's version (e.g. the project's conventions)."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Concurrency key <span className="text-zinc-500">(optional)</span>
            <input
              // Keyed on the trigger: each trigger has its own fields.
              key={`concurrencyKey:${trigger}:${values.concurrencyKey}`}
              name="concurrencyKey"
              maxLength={150}
              defaultValue={concurrencyKeyFor(trigger, values)}
              placeholder={
                work ? "{{workItem.id}}" : "{{repository}}#{{issue.number}}"
              }
              className={`${inputClass} font-mono`}
            />
            <span className="mt-1 block text-xs text-zinc-500">
              Tasks of this automation with the same key don&apos;t run side by
              side; empty for no limit.
              {work
                ? ` It can use ${WORK_FIELDS.map((field) => `{{${field}}}`).join(", ")}.`
                : ""}
            </span>
          </label>
          <label className="block text-sm">
            While one with the same key is unfinished
            {select(
              "concurrencyPolicy",
              CONCURRENCY_POLICIES.map(({ value, label }) => ({
                value,
                label,
              })),
            )}
          </label>
        </div>
      </fieldset>

      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
