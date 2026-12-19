"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/harmonia";
import { CriteriaEditor } from "@/app/components/criteria-editor";
import {
  DEPENDENCY_CHOICES,
  PRIORITIES,
  ROLES,
  WORK_TYPES,
  type WorkScope,
} from "@/lib/work";

import type { FormState } from "@/app/orgs/[organizationId]/projects/[projectId]/actions";
import {
  addWorkDependencyAction,
  assignWorkAction,
  createWorkItemAction,
  updateWorkItemAction,
  type WorkItemRef,
} from "./actions";

export interface Option {
  value: string;
  label: string;
}

/** A select starting from `values[name]`, keyed: a form reset doesn't move a select to a new defaultValue. */
export function Select({
  name,
  choices,
  values,
  fallback,
}: {
  name: string;
  choices: readonly Option[];
  values: Record<string, string>;
  fallback: string;
}) {
  return (
    <select
      key={`${name}:${values[name]}`}
      name={name}
      defaultValue={values[name] ?? fallback}
      className={inputClass}
    >
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  );
}

/** A work item's content: title, kind, priority, due date, its brief and whether it needs a review. */
export function WorkItemFields({
  values,
  withStatus,
  withDue = true,
}: {
  values: Record<string, string>;
  /** New work: where it starts (backlog or to do). */
  withStatus: boolean;
  /** A due date (a template has none: it's given when work is made). */
  withDue?: boolean;
}) {
  const columns = 2 + (withStatus ? 1 : 0) + (withDue ? 1 : 0);
  return (
    <>
      <label className="block text-sm">
        Title
        <input
          name="title"
          required
          maxLength={300}
          defaultValue={values.title}
          className={inputClass}
        />
      </label>
      <div
        className={`grid gap-3 ${columns === 4 ? "sm:grid-cols-4" : columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}
      >
        <label className="block text-sm">
          Kind
          <Select
            name="type"
            choices={WORK_TYPES}
            values={values}
            fallback="task"
          />
        </label>
        <label className="block text-sm">
          Priority
          <Select
            name="priority"
            choices={PRIORITIES}
            values={values}
            fallback="medium"
          />
        </label>
        {withStatus ? (
          <label className="block text-sm">
            Starts in
            <Select
              name="status"
              choices={[
                { value: "backlog", label: "Backlog" },
                { value: "todo", label: "To do" },
              ]}
              values={values}
              fallback="backlog"
            />
          </label>
        ) : null}
        {withDue ? (
          <label className="block text-sm">
            Due <span className="text-zinc-500">(optional)</span>
            <input
              name="dueAt"
              type="date"
              defaultValue={values.dueAt}
              className={inputClass}
            />
          </label>
        ) : null}
      </div>
      <label className="block text-sm">
        What and why <span className="text-zinc-500">(Markdown)</span>
        <textarea
          name="description"
          rows={4}
          defaultValue={values.description}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        Expected outcome <span className="text-zinc-500">(optional)</span>
        <textarea
          name="expectedOutcome"
          rows={2}
          defaultValue={values.expectedOutcome}
          className={inputClass}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            ["requirements", "Requirements"],
            ["constraints", "Constraints"],
          ] as const
        ).map(([name, label]) => (
          <label key={name} className="block text-sm">
            {label} <span className="text-zinc-500">(one per line)</span>
            <textarea
              name={name}
              rows={3}
              defaultValue={values[name]}
              placeholder="KEY: what (or just what)"
              className={inputClass}
            />
          </label>
        ))}
      </div>
      <CriteriaEditor
        key={`criteria-${values.criteria}`}
        initial={values.criteria}
        forWork
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          key={`needsReview:${values.needsReview}`}
          type="checkbox"
          name="needsReview"
          defaultChecked={values.needsReview === "on"}
        />
        A person reviews it before it&apos;s done
      </label>
    </>
  );
}

/**
 * New work in a scope: a project's (with the project's department) or the
 * organization's outside any project; a child of `parentId` when given.
 */
export function NewWorkItemForm({
  scope,
  parentId,
}: {
  scope: WorkScope;
  parentId?: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createWorkItemAction.bind(null, { ...scope, parentId }),
    {},
  );
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      <WorkItemFields values={state.values ?? {}} withStatus />
      <p className="text-xs text-zinc-500">
        {scope.projectId
          ? "An agent made responsible for it runs a task with this brief, when the project has an automation for assigned work."
          : "Work outside a project is for people: an agent's task needs a project, so automations start agents only on a project's work."}
      </p>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Create"}
      </button>
    </form>
  );
}

/** Changes a work item's content (its status moves only through its transitions). */
export function EditWorkItemForm({
  workItem,
  version,
  initial,
}: {
  workItem: WorkItemRef;
  version: number;
  /** The fields from the work item as read (`workFieldsOf`). */
  initial: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    updateWorkItemAction.bind(null, { ...workItem, version }),
    {},
  );
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      <WorkItemFields values={state.values ?? initial} withStatus={false} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

/** Assigns a person, a team, an agent or a council a role on the work item. */
export function AssignForm({
  workItem,
  persons,
  teams,
  agents,
  councils,
}: {
  workItem: WorkItemRef;
  /** `person:<id>` values. */
  persons: Option[];
  /** `team:<id>` values: active teams. */
  teams: Option[];
  /** `agent:<id>` values: active agents with a published version. */
  agents: Option[];
  /** `council:<id>` values: active councils with a version. */
  councils: Option[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    assignWorkAction.bind(null, workItem),
    {},
  );
  const values = state.values ?? {};
  const groups = [
    { label: "Agents", options: agents },
    { label: "Councils", options: councils },
    { label: "People", options: persons },
    { label: "Teams", options: teams },
  ].filter((group) => group.options.length > 0);
  if (groups.length === 0) {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        No one to assign: the organization has no persons or teams you can see,
        and no agent or council with a published version.
      </p>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <FormError error={state.error} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          Who
          <select
            key={`assignee:${values.assignee}`}
            name="assignee"
            defaultValue={values.assignee ?? ""}
            className={inputClass}
          >
            <option value="">Choose…</option>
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
        </label>
        <label className="block text-sm">
          As
          <Select
            name="role"
            choices={ROLES}
            values={values}
            fallback="responsible"
          />
        </label>
        <label className="block grow text-sm">
          Why <span className="text-zinc-500">(optional)</span>
          <input
            name="reason"
            maxLength={2000}
            defaultValue={values.reason}
            className={inputClass}
          />
        </label>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Assigning…" : "Assign"}
        </button>
      </div>
      <p className="text-xs text-zinc-500">
        A new responsible one replaces the current one. A team or a council made
        responsible is recorded only: no agent is started for it.
      </p>
    </form>
  );
}

/** Relates the work item to another of its scope: it blocks it, waits for it, or relates to it. */
export function DependencyForm({
  workItem,
  candidates,
}: {
  workItem: WorkItemRef;
  /** Work items it can relate to: their IDs and titles. */
  candidates: Option[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    addWorkDependencyAction.bind(null, workItem),
    {},
  );
  const values = state.values ?? {};
  if (candidates.length === 0) {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        No other work here to relate it to.
      </p>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <FormError error={state.error} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          This work
          <Select
            name="relation"
            choices={DEPENDENCY_CHOICES}
            values={values}
            fallback="blocked_by"
          />
        </label>
        <label className="block grow text-sm">
          Work
          <Select
            name="other"
            choices={[{ value: "", label: "Choose…" }, ...candidates]}
            values={values}
            fallback=""
          />
        </label>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <p className="text-xs text-zinc-500">
        Work that something unfinished blocks shows as blocked until that is
        done or cancelled.
      </p>
    </form>
  );
}
