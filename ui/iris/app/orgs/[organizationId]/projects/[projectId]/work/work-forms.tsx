"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";
import { PRIORITIES, ROLES, WORK_TYPES } from "@/lib/work";

import type { FormState, ProjectRef } from "../actions";
import { assignWorkAction, createWorkItemAction } from "./actions";

/** A new work item of the project: what it is, its brief, and where it starts. */
export function NewWorkItemForm({ project }: { project: ProjectRef }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createWorkItemAction.bind(null, project),
    {},
  );
  const values = state.values ?? {};
  const select = (
    name: string,
    choices: { value: string; label: string }[],
    fallback: string,
  ) => (
    // Keyed: a form reset doesn't move a select to a new defaultValue.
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
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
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
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block text-sm">
          Kind
          {select("type", WORK_TYPES, "task")}
        </label>
        <label className="block text-sm">
          Priority
          {select("priority", PRIORITIES, "medium")}
        </label>
        <label className="block text-sm">
          Starts in
          {select(
            "status",
            [
              { value: "backlog", label: "Backlog" },
              { value: "todo", label: "To do" },
            ],
            "backlog",
          )}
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
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ["requirements", "Requirements"],
            ["constraints", "Constraints"],
            ["acceptanceCriteria", "Acceptance criteria"],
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
      <label className="flex items-center gap-2 text-sm">
        <input
          key={`needsReview:${values.needsReview}`}
          type="checkbox"
          name="needsReview"
          defaultChecked={values.needsReview === "on"}
        />
        A person reviews it before it&apos;s done
      </label>
      <p className="text-xs text-zinc-500">
        An agent made responsible for it runs a task with this brief, when the
        project has an automation for assigned work.
      </p>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Create"}
      </button>
    </form>
  );
}

interface Option {
  value: string;
  label: string;
}

/** Assigns a person or an agent a role on the work item. */
export function AssignForm({
  workItem,
  persons,
  agents,
}: {
  workItem: ProjectRef & { workItemId: string };
  /** `person:<id>` values. */
  persons: Option[];
  /** `agent:<id>` values: active agents with a published version. */
  agents: Option[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    assignWorkAction.bind(null, workItem),
    {},
  );
  const values = state.values ?? {};
  if (persons.length === 0 && agents.length === 0) {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        No one to assign: the organization has no persons you can see, and no
        agent with a published version.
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
            {agents.length ? (
              <optgroup label="Agents">
                {agents.map((agent) => (
                  <option key={agent.value} value={agent.value}>
                    {agent.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {persons.length ? (
              <optgroup label="People">
                {persons.map((person) => (
                  <option key={person.value} value={person.value}>
                    {person.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
        <label className="block text-sm">
          As
          <select
            key={`role:${values.role}`}
            name="role"
            defaultValue={values.role ?? "responsible"}
            className={inputClass}
          >
            {ROLES.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}
              </option>
            ))}
          </select>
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
        A new responsible one replaces the current one.
      </p>
    </form>
  );
}
