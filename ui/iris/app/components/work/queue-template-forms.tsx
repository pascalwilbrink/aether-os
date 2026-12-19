"use client";

import { useActionState, useState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/harmonia";
import {
  PRIORITIES,
  WORK_STATUSES,
  WORK_TYPES,
  workStatus,
  type PartRow,
  type WorkScope,
} from "@/lib/work";

import type { FormState } from "@/app/orgs/[organizationId]/projects/[projectId]/actions";
import {
  createWorkQueueAction,
  createWorkTemplateAction,
  updateWorkQueueAction,
  updateWorkTemplateAction,
  workFromTemplateAction,
} from "./actions";
import { Select, WorkItemFields, type Option } from "./work-forms";

/** Assignees to choose from, grouped (people, teams, agents, councils). */
export type AssigneeGroups = { label: string; options: Option[] }[];

/** A select of assignees with an empty first choice, keyed on its default. */
function AssigneeSelect({
  name,
  groups,
  values,
  empty,
  extra = [],
}: {
  name: string;
  groups: AssigneeGroups;
  values: Record<string, string>;
  empty: string;
  extra?: Option[];
}) {
  return (
    <select
      key={`${name}:${values[name]}`}
      name={name}
      defaultValue={values[name] ?? ""}
      className={inputClass}
    >
      <option value="">{empty}</option>
      {extra.map((entry) => (
        <option key={entry.value} value={entry.value}>
          {entry.label}
        </option>
      ))}
      {groups.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.options.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** A row of checkboxes named `<prefix>:<value>`. */
function Checks({
  legend,
  prefix,
  choices,
  values,
}: {
  legend: string;
  prefix: string;
  choices: readonly Option[];
  values: Record<string, string>;
}) {
  return (
    <fieldset className="text-sm">
      <legend>{legend}</legend>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {choices.map((choice) => {
          const name = `${prefix}:${choice.value}`;
          return (
            <label key={name} className="flex items-center gap-1.5">
              <input
                key={`${name}:${values[name]}`}
                type="checkbox"
                name={name}
                defaultChecked={values[name] === "on"}
              />
              {choice.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * A queue's name, owner and filter: a new queue of the scope, or changing
 * one (`queue` with its version and fields).
 */
export function QueueForm({
  scope,
  queue,
  groups,
  owners,
  teams,
}: {
  scope: WorkScope;
  queue?: { queueId: string; version: number; fields: Record<string, string> };
  /** Everyone work can be assigned to. */
  groups: AssigneeGroups;
  /** People and teams, who can own a queue. */
  owners: AssigneeGroups;
  /** Teams, as `teamId` values. */
  teams: Option[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    queue
      ? updateWorkQueueAction.bind(null, {
          ...scope,
          queueId: queue.queueId,
          version: queue.version,
        })
      : createWorkQueueAction.bind(null, scope),
    {},
  );
  const values = state.values ?? queue?.fields ?? {};
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Name
          <input
            name="name"
            required
            maxLength={100}
            defaultValue={values.name}
            placeholder="Triage, Needs review by Platform, …"
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Looked after by <span className="text-zinc-500">(optional)</span>
          <AssigneeSelect
            name="owner"
            groups={owners}
            values={values}
            empty="No one"
          />
        </label>
      </div>
      <label className="block text-sm">
        What it&apos;s for <span className="text-zinc-500">(optional)</span>
        <textarea
          name="description"
          rows={2}
          maxLength={4000}
          defaultValue={values.description}
          className={inputClass}
        />
      </label>
      <Checks
        legend="Status (none checked: every open status)"
        prefix="status"
        choices={WORK_STATUSES.map((status) => ({
          value: status,
          label: workStatus(status).label,
        }))}
        values={values}
      />
      <Checks
        legend="Kind (none checked: any)"
        prefix="type"
        choices={WORK_TYPES}
        values={values}
      />
      <Checks
        legend="Priority (none checked: any)"
        prefix="priority"
        choices={PRIORITIES}
        values={values}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm">
          Responsible
          <AssigneeSelect
            name="responsible"
            groups={groups}
            values={values}
            empty="Anyone or no one"
            extra={[{ value: "none", label: "No one (to be taken)" }]}
          />
        </label>
        <label className="block text-sm">
          Reviewed by
          <AssigneeSelect
            name="reviewer"
            groups={groups}
            values={values}
            empty="Anyone or no one"
          />
        </label>
        <label className="block text-sm">
          Owned by team
          <Select
            name="teamId"
            choices={[{ value: "", label: "Any" }, ...teams]}
            values={values}
            fallback=""
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : queue ? "Save" : "Create"}
      </button>
    </form>
  );
}

/** The template's parts as rows (title, kind, who does it), sent as JSON in `parts`. */
function PartsEditor({
  initial,
  groups,
}: {
  initial: PartRow[];
  groups: AssigneeGroups;
}) {
  const [rows, setRows] = useState<PartRow[]>(initial);
  const change = (index: number, patch: Partial<PartRow>) =>
    setRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <fieldset className="space-y-2 text-sm">
      <legend>Parts</legend>
      <input type="hidden" name="parts" value={JSON.stringify(rows)} />
      {rows.length === 0 ? (
        <p className="text-xs text-zinc-500">
          None: work from it has no parts. Each part is made as a child work
          item.
        </p>
      ) : null}
      {rows.map((row, index) => (
        <div key={index} className="flex flex-wrap items-end gap-2">
          <label className="block grow text-sm">
            <span className="sr-only">Title of part {index + 1}</span>
            <input
              value={row.title}
              onChange={(event) => change(index, { title: event.target.value })}
              maxLength={300}
              placeholder="What this part is"
              className={inputClass}
            />
          </label>
          <select
            value={row.type}
            onChange={(event) =>
              change(index, { type: event.target.value as PartRow["type"] })
            }
            aria-label={`Kind of part ${index + 1}`}
            className={inputClass}
          >
            {WORK_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
          <select
            value={row.responsible}
            onChange={(event) =>
              change(index, { responsible: event.target.value })
            }
            aria-label={`Who does part ${index + 1}`}
            className={inputClass}
          >
            <option value="">No one yet</option>
            {groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setRows(rows.filter((_, at) => at !== index))}
            className={secondaryButtonClass}
          >
            Remove
          </button>
        </div>
      ))}
      {rows.length < 50 ? (
        <button
          type="button"
          onClick={() =>
            setRows([...rows, { title: "", type: "task", responsible: "" }])
          }
          className={secondaryButtonClass}
        >
          Add a part
        </button>
      ) : null}
    </fieldset>
  );
}

/**
 * A template's name and the work it makes: a new template of the scope, or
 * changing one (`template` with its version, fields and parts).
 */
export function TemplateForm({
  scope,
  template,
  groups,
}: {
  scope: WorkScope;
  template?: {
    templateId: string;
    version: number;
    fields: Record<string, string>;
    parts: PartRow[];
  };
  groups: AssigneeGroups;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    template
      ? updateWorkTemplateAction.bind(null, {
          ...scope,
          templateId: template.templateId,
          version: template.version,
        })
      : createWorkTemplateAction.bind(null, scope),
    {},
  );
  const values = state.values ?? template?.fields ?? {};
  let parts = template?.parts ?? [];
  if (state.values?.parts) {
    try {
      parts = JSON.parse(state.values.parts) as PartRow[];
    } catch {
      // Keep the template's own.
    }
  }
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Template name
          <input
            name="name"
            required
            maxLength={100}
            defaultValue={values.name}
            placeholder="Incident, Release, Onboarding, …"
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          What it&apos;s for <span className="text-zinc-500">(optional)</span>
          <input
            name="templateDescription"
            maxLength={4000}
            defaultValue={values.templateDescription}
            className={inputClass}
          />
        </label>
      </div>
      <h3 className="pt-2 text-sm font-medium">The work it makes</h3>
      <WorkItemFields values={values} withStatus={false} withDue={false} />
      <label className="block text-sm">
        Responsible by default <span className="text-zinc-500">(optional)</span>
        <AssigneeSelect
          name="responsible"
          groups={groups}
          values={values}
          empty="No one yet"
        />
      </label>
      <PartsEditor
        key={JSON.stringify(parts)}
        initial={parts}
        groups={groups}
      />
      <p className="text-xs text-zinc-500">
        Who is responsible by default is assigned when work is made from it, as
        any assignment: an agent starts when the project has an automation for
        assigned work.
      </p>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : template ? "Save" : "Create"}
      </button>
    </form>
  );
}

/**
 * Making work from a template: where it goes (from the organization's pages,
 * a project or none), where it starts, and what replaces its title,
 * priority and due date.
 */
export function FromTemplateForm({
  scope,
  templateId,
  projects,
}: {
  scope: WorkScope;
  templateId: string;
  /** From the organization's pages: the projects it can go to. */
  projects?: Option[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    workFromTemplateAction.bind(null, { ...scope, templateId }),
    {},
  );
  const values = state.values ?? {};
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        {projects ? (
          <label className="block text-sm">
            In
            <Select
              name="project"
              choices={[{ value: "", label: "No project" }, ...projects]}
              values={values}
              fallback=""
            />
          </label>
        ) : null}
        <label className="block text-sm">
          Title{" "}
          <span className="text-zinc-500">(else the template&apos;s)</span>
          <input
            name="title"
            maxLength={300}
            defaultValue={values.title}
            className={inputClass}
          />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm">
          Starts in
          <Select
            name="status"
            choices={[
              { value: "backlog", label: "Backlog" },
              { value: "todo", label: "To do" },
            ]}
            values={values}
            fallback="todo"
          />
        </label>
        <label className="block text-sm">
          Priority
          <Select
            name="priority"
            choices={[{ value: "", label: "The template's" }, ...PRIORITIES]}
            values={values}
            fallback=""
          />
        </label>
        <label className="block text-sm">
          Due <span className="text-zinc-500">(optional)</span>
          <input
            name="dueAt"
            type="date"
            defaultValue={values.dueAt}
            className={inputClass}
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Making…" : "Make the work"}
      </button>
    </form>
  );
}
