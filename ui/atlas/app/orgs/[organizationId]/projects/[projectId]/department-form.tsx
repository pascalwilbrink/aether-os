"use client";

import { useActionState } from "react";

import { buttonClass, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";

import { FormStatus } from "../../../../components/form-status";

/**
 * The department a project is in: the active departments, the current one
 * even when it's archived (shown as such), or none.
 */
export function ProjectDepartmentForm({
  action,
  departments,
  current,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  departments: { id: string; name: string; archived: boolean }[];
  current: string | null;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    // Keyed on the current department, so the select shows it after the page refreshes.
    <form key={current ?? ""} action={run} className="space-y-3">
      <label className="block text-sm">
        Department
        <select
          name="departmentId"
          defaultValue={current ?? ""}
          className={inputClass}
        >
          <option value="">None</option>
          {departments.map((department) => (
            <option
              key={department.id}
              value={department.id}
              disabled={department.archived}
            >
              {department.name}
              {department.archived ? " (archived)" : ""}
            </option>
          ))}
        </select>
      </label>
      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Moving…" : "Move project"}
      </button>
    </form>
  );
}
