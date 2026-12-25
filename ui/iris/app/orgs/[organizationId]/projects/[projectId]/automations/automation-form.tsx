"use client";

import { useActionState, useState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";
import {
  KnowledgePicker,
  type KnowledgeOption,
} from "@/app/components/knowledge-picker";
import {
  CONCURRENCY_POLICIES,
  CONDITION_TESTS,
  CRON_PRESETS,
  EVENTS,
  FAILURE_REASONS,
  FORM_TRIGGERS,
  OUTCOMES,
  PERMISSIONS,
  conditionOf,
  conditionRows,
  concurrencyKeyFor,
  fieldsFor,
  parseCondition,
  type AutomationFields,
  type CatalogueEvent,
  type ConditionRow,
  type ConditionRows,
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
  /** The project's workflows that aren't archived. */
  workflows: Option[];
  /** Kairos's catalogue of events an automation may fire on. */
  events: CatalogueEvent[];
  /** IANA time zones, for a schedule. */
  timezones: string[];
}

/**
 * An automation's trigger and what it starts, for a new one or to change
 * one. The trigger: a GitHub issue event, an agent made responsible for
 * work in Ergon (the task is the work item's), a schedule, a task of the
 * project ending, or one of the platform's events (with a condition over
 * its fields). What it starts: a task written here, a template's task or
 * a workflow. The texts can use the trigger's fields.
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
  const [kind, setKind] = useState<"task" | "template" | "workflow">(
    values.kind === "template" || values.kind === "workflow"
      ? values.kind
      : "task",
  );
  const [trigger, setTrigger] = useState<FormTrigger>(
    FORM_TRIGGERS.some((entry) => entry.value === values.trigger)
      ? (values.trigger as FormTrigger)
      : "github.issue",
  );
  const [eventName, setEventName] = useState(values.eventName ?? "");
  const work = trigger === "ergon.work-assigned";
  const event = options.events.find((entry) => entry.event === eventName);
  const fieldNames = fieldsFor(trigger, event);
  // A work trigger starts the work item's task or a workflow.
  const kinds = work
    ? (["task", "workflow"] as const)
    : (["task", "template", "workflow"] as const);
  // Switching to a work trigger, a template's task becomes the work item's.
  const shownKind = work && kind === "template" ? "task" : kind;
  const workflow = shownKind === "workflow";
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
        ) : trigger === "schedule" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              When it fires (cron)
              <input
                name="cron"
                required
                maxLength={100}
                list="cron-presets"
                defaultValue={values.cron}
                placeholder="0 9 * * 1-5"
                className={`${inputClass} font-mono`}
              />
              <datalist id="cron-presets">
                {CRON_PRESETS.map((preset) => (
                  <option key={preset.value} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
              </datalist>
              <span className="mt-1 block text-xs text-zinc-500">
                Minute, hour, day of the month, month, day of the week (e.g.
                0 9 * * 1-5 is weekdays at 9:00), or @daily; at most every 5
                minutes. Times missed while it&apos;s paused don&apos;t fire.
              </span>
            </label>
            <label className="block text-sm">
              Time zone
              <input
                name="timezone"
                list="timezones"
                maxLength={64}
                defaultValue={values.timezone || "UTC"}
                className={inputClass}
              />
              <datalist id="timezones">
                {options.timezones.map((zone) => (
                  <option key={zone} value={zone} />
                ))}
              </datalist>
            </label>
            <label className="block text-sm">
              Repository its tasks work in
              {select(
                "repositoryLinkId",
                options_(options.repositories),
                "None",
              )}
            </label>
          </div>
        ) : trigger === "hephaestus.task" ? (
          <>
            <div className="space-y-1 text-sm">
              <p>When a task of this project</p>
              <div className="flex flex-wrap gap-4">
                {OUTCOMES.map(({ value, label }) => (
                  <span key={value}>{checkbox(`outcome:${value}`, label)}</span>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                Ran by
                {select(
                  "taskAgentId",
                  options_(options.agents),
                  "Any agent",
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
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer">
                Only failures for these reasons{" "}
                <span className="text-zinc-500">(none checked: any)</span>
              </summary>
              <div className="mt-2 grid gap-1 sm:grid-cols-2">
                {FAILURE_REASONS.map(({ value, label }) => (
                  <span key={value}>{checkbox(`reason:${value}`, label)}</span>
                ))}
              </div>
            </details>
            {checkbox("includeSubtasks", "Subtasks too, not only top-level tasks")}
            {checkbox(
              "includeAutomationTasks",
              "Tasks other automations started too (never its own)",
            )}
          </>
        ) : trigger === "event" ? (
          <>
            {options.events.length === 0 ? (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                Kairos&apos;s list of events can&apos;t be read right now: type
                the event&apos;s name, and Kairos checks it when it&apos;s saved.
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                Event
                {options.events.length ? (
                  <select
                    name="eventName"
                    value={eventName}
                    onChange={(change) => setEventName(change.target.value)}
                    className={inputClass}
                  >
                    <option value="" disabled>
                      Choose an event
                    </option>
                    {eventGroups(options.events).map(([service, entries]) => (
                      <optgroup key={service} label={service}>
                        {entries.map((entry) => (
                          <option key={entry.event} value={entry.event}>
                            {entry.summary}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                ) : (
                  <input
                    name="eventName"
                    value={eventName}
                    onChange={(change) => setEventName(change.target.value)}
                    placeholder="ergon.work-item.status-changed"
                    className={`${inputClass} font-mono`}
                  />
                )}
                {event ? (
                  <span className="mt-1 block font-mono text-xs text-zinc-500">
                    {event.event}
                  </span>
                ) : null}
              </label>
            <label className="block text-sm">
              Repository its tasks work in
              {select(
                "repositoryLinkId",
                options_(options.repositories),
                "None",
              )}
            </label>
            </div>
            <ConditionEditor
              key={`when:${eventName}:${values.when}`}
              start={values.trigger === "event" && values.eventName === eventName ? values.when : ""}
              fields={event?.fields ?? []}
            />
            {checkbox(
              "includeServiceAccounts",
              "Also what service accounts did (agents' tasks, other automations; never its own)",
            )}
          </>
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
        <legend className="font-medium">Start</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {kinds.map((value) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="kind"
                value={value}
                checked={shownKind === value}
                onChange={() => setKind(value)}
              />
              {value === "workflow"
                ? "A workflow"
                : value === "template"
                  ? "A task from a template"
                  : work
                    ? "The work item's task"
                    : "A task written here"}
            </label>
          ))}
        </div>
        {workflow ? (
          options.workflows.length === 0 ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              This project has no workflows yet: make one on its Workflows tab.
            </p>
          ) : (
            <label className="block text-sm">
              Workflow
              {select("workflowId", options_(options.workflows))}
              <span className="mt-1 block text-xs text-zinc-500">
                Each time it fires, a run of the workflow&apos;s published
                version starts{work ? ", carrying the work item" : ""}; it sees
                the trigger&apos;s fields as trigger.&lt;name&gt;. Its steps say
                which results need review.
              </span>
            </label>
          )
        ) : work ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            The work item&apos;s: its title, description, requirements, expected
            outcome, constraints and acceptance criteria, run by the agent made
            responsible.
          </p>
        ) : (
          <>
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
            <FieldsHint fields={fieldNames} />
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
        {trigger === "github.issue" && !workflow
          ? checkbox(
              "workInRepository",
              "Works in the issue's repository (its commits come back as a pull request)",
            )
          : trigger === "event" && eventName.startsWith("proxenos.git.") && !workflow
            ? checkbox(
                "workInRepository",
                "Works in the repository the event came from",
              )
            : null}
        <label className="block text-sm">
          At most this many of its tasks at once{" "}
          <span className="text-zinc-500">(optional, 1 to 100)</span>
          <input
            name="maxActiveTasks"
            type="number"
            min={1}
            max={100}
            defaultValue={values.maxActiveTasks}
            className={`${inputClass} w-32`}
          />
          <span className="mt-1 block text-xs text-zinc-500">
            More wait, queued, until one finishes; empty for no limit beyond
            the project&apos;s.
          </span>
        </label>
        <KnowledgePicker
          knowledge={options.knowledge}
          checked={(values.context ?? "").split(",")}
          hint="Pinned on every task it starts, at that day's version (e.g. the project's conventions)."
        />
        {workflow ? null : (
          <>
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
                work
                  ? "{{workItem.id}}"
                  : trigger === "github.issue"
                    ? "{{repository}}#{{issue.number}}"
                    : undefined
              }
              className={`${inputClass} font-mono`}
            />
            <span className="mt-1 block text-xs text-zinc-500">
              Tasks of this automation with the same key don&apos;t run side by
              side; empty for no limit.
              {fieldNames.length
                ? ` It can use ${fieldNames.map((field) => `{{${field}}}`).join(", ")}.`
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
          </>
        )}
      </fieldset>

      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}

/** The catalogue by service, in its order. */
function eventGroups(events: CatalogueEvent[]): [string, CatalogueEvent[]][] {
  const groups = new Map<string, CatalogueEvent[]>();
  for (const entry of events)
    groups.set(entry.service, [...(groups.get(entry.service) ?? []), entry]);
  return [...groups];
}

/** The `{{field}}`s the texts can use, or that the trigger has none. */
function FieldsHint({ fields }: { fields: string[] }) {
  return (
    <p className="text-xs text-zinc-500">
      {fields.length
        ? `The text can use ${fields.map((field) => `{{${field}}}`).join(", ")}.`
        : "This trigger has no fields for the text."}
    </p>
  );
}

const EMPTY_ROW: ConditionRow = { field: "", test: "equals", value: "" };

/**
 * An event trigger's condition (`when`): rows of field, test and value,
 * all or any of them, sent as Kairos's condition in JSON. A condition
 * deeper than that (made through the API) is shown as its JSON to edit.
 */
function ConditionEditor({
  start,
  fields,
}: {
  start: string;
  fields: CatalogueEvent["fields"];
}) {
  const parsed = parseCondition(start);
  const initial =
    "error" in parsed ? null : conditionRows(parsed.when);
  const [rows, setRows] = useState<ConditionRows | null>(initial);
  const [json, setJson] = useState(start);
  const update = (index: number, change: Partial<ConditionRow>) =>
    setRows((current) =>
      current && {
        ...current,
        rows: current.rows.map((row, at) =>
          at === index ? { ...row, ...change } : row,
        ),
      },
    );

  if (!rows) {
    return (
      <label className="block text-sm">
        Only when <span className="text-zinc-500">(Kairos&apos;s condition, as JSON)</span>
        <textarea
          name="when"
          rows={5}
          value={json}
          onChange={(change) => setJson(change.target.value)}
          className={`${inputClass} font-mono`}
        />
        <span className="mt-1 block text-xs text-zinc-500">
          It&apos;s more than the rows below can show (all, any and not nested).
          Empty fires on every such event.
        </span>
      </label>
    );
  }
  const condition = conditionOf(rows);
  return (
    <fieldset className="space-y-2 text-sm">
      <legend>
        Only when{" "}
        <span className="text-zinc-500">(no rows: on every such event)</span>
      </legend>
      <input
        type="hidden"
        name="when"
        value={condition ? JSON.stringify(condition) : ""}
      />
      {rows.rows.length > 1 ? (
        <select
          aria-label="All or any"
          value={rows.mode}
          onChange={(change) =>
            setRows({ ...rows, mode: change.target.value as "all" | "any" })
          }
          className={`${inputClass} w-auto`}
        >
          <option value="all">All of these hold</option>
          <option value="any">Any of these holds</option>
        </select>
      ) : null}
      <datalist id="event-fields">
        {fields.map((field) => (
          <option key={field.name} value={field.name}>
            {field.description}
          </option>
        ))}
      </datalist>
      {rows.rows.map((row, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Field"
            list="event-fields"
            value={row.field}
            onChange={(change) => update(index, { field: change.target.value })}
            placeholder={fields[0]?.name ?? "field"}
            className={`${inputClass} w-56 font-mono`}
          />
          <select
            aria-label="Test"
            value={row.test}
            onChange={(change) =>
              update(index, { test: change.target.value as ConditionRow["test"] })
            }
            className={`${inputClass} w-auto`}
          >
            {CONDITION_TESTS.map((test) => (
              <option key={test.value} value={test.value}>
                {test.label}
              </option>
            ))}
          </select>
          {row.test === "exists" || row.test === "missing" ? null : (
            <input
              aria-label="Value"
              value={row.value}
              onChange={(change) => update(index, { value: change.target.value })}
              placeholder={row.test === "in" ? "done, cancelled" : "value"}
              className={`${inputClass} w-48`}
            />
          )}
          <button
            type="button"
            onClick={() =>
              setRows({ ...rows, rows: rows.rows.filter((_, at) => at !== index) })
            }
            className="text-xs underline"
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setRows({ ...rows, rows: [...rows.rows, EMPTY_ROW] })}
        className="text-xs underline"
      >
        Add a test
      </button>
      {fields.length ? (
        <p className="text-xs text-zinc-500">
          Its fields: {fields.map((field) => field.name).join(", ")}. Values are
          compared as text.
        </p>
      ) : null}
    </fieldset>
  );
}
