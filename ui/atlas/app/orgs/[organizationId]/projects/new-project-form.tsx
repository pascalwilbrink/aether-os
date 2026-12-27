"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";
import { slugify } from "@/lib/onboarding";

import { FormStatus } from "../../../components/form-status";

/**
 * A new project: its name, a slug that follows the name until it's edited,
 * a description, the department it's in, and whether it starts with the
 * automation for assigned work. A created project opens (the action
 * redirects); a refused form keeps what was typed.
 */
export function NewProjectForm({
  action,
  departments,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  departments: { id: string; name: string }[];
}) {
  const [state, run, pending] = useActionState(action, {});
  const value = (name: string) => state.values?.text[name] ?? "";
  const [name, setName] = useState("");
  const [slug, setSlug] = useState<string | null>(null);

  return (
    // Keyed on the refused values, so the fields start from them after React resets the form.
    <form
      key={JSON.stringify(state.values ?? null)}
      action={run}
      className="space-y-3"
    >
      <label className="block text-sm">
        Name
        <input
          name="name"
          required
          maxLength={200}
          defaultValue={value("name")}
          onChange={(event) => setName(event.target.value)}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        Slug
        <input
          name="slug"
          required
          minLength={3}
          maxLength={63}
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          value={slug ?? (value("slug") || slugify(name))}
          onChange={(event) => setSlug(event.target.value.toLowerCase())}
          className={`${inputClass} font-mono`}
        />
        <span className="text-xs text-zinc-500">
          Lowercase letters, digits and single dashes; unique in the
          organization, and can&apos;t change later.
        </span>
      </label>
      <label className="block text-sm">
        Description <span className="text-zinc-500">(optional)</span>
        <textarea
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={value("description")}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        Department
        <select
          name="departmentId"
          defaultValue={value("departmentId")}
          className={inputClass}
        >
          <option value="">None</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="automate"
          defaultChecked={state.values ? value("automate") === "on" : true}
          className="mt-1"
        />
        <span>
          Start agents on work they&apos;re made responsible for
          <span className="block text-xs text-zinc-500">
            An automation, changed later in Iris; what agents produce waits for
            a person&apos;s approval.
          </span>
        </span>
      </label>
      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create project"}
      </button>
    </form>
  );
}
