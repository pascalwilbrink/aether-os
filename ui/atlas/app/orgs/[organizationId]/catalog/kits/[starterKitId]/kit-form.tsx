"use client";

import { useActionState, useState } from "react";

import { buttonClass, inputClass } from "@aether-os/design";

import type { FormState } from "@/lib/forms";
import {
  parameterInput as parameterInputName,
  type ModelChoice,
  type ParameterField,
} from "@/lib/kits";
import { slugify } from "@/lib/onboarding";

import { FormStatus } from "../../../../../components/form-status";
import { KitParameter } from "../../../../../components/kit-parameter";

/**
 * A kit's parameters and where its project goes: a new project (name, a
 * slug following it, description, department) or an existing one, and the
 * agent for the setup task when the kit names none. A refused form keeps
 * what was typed.
 */
export function KitForm({
  action,
  fields,
  projects,
  departments,
  agents,
  models,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  fields: ParameterField[];
  /** Pylon's chat models, for a kit's model; null when Pylon doesn't answer. */
  models: ModelChoice[] | null;
  projects: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  agents: { id: string; name: string }[] | null;
}) {
  const [state, run, pending] = useActionState(action, {});
  const sent = state.values?.text;
  const value = (name: string, initial = "") =>
    sent ? (sent[name] ?? "") : initial;
  const [target, setTarget] = useState(value("target", "new") || "new");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState<string | null>(null);

  return (
    <form
      key={JSON.stringify(state.values ?? null)}
      action={run}
      className="space-y-5"
    >
      {fields.length > 0 ? (
        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-medium">Parameters</legend>
          {fields.map((field) => (
            <KitParameter
              key={field.name}
              field={field}
              initial={value(parameterInputName(field.name), field.initial)}
              models={models}
            />
          ))}
        </fieldset>
      ) : null}

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-medium">Project</legend>
        <div className="flex gap-4 text-sm">
          {(["new", "existing"] as const).map((option) => (
            <label key={option} className="flex items-center gap-1.5">
              <input
                type="radio"
                name="target"
                value={option}
                checked={target === option}
                onChange={() => setTarget(option)}
              />
              {option === "new" ? "A new project" : "An existing project"}
            </label>
          ))}
        </div>
        {target === "existing" ? (
          <label className="block text-sm">
            Project
            <select
              name="projectId"
              required
              defaultValue={value("projectId")}
              className={inputClass}
            >
              <option value="">Choose…</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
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
            </label>
            <label className="block text-sm">
              Description <span className="text-zinc-500">(optional)</span>
              <textarea
                name="description"
                rows={2}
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
          </>
        )}
      </fieldset>

      {agents ? (
        <label className="block text-sm">
          Agent for the setup task{" "}
          <span className="text-zinc-500">(when the kit makes files)</span>
          <select
            name="setupAgentId"
            defaultValue={value("setupAgentId")}
            className={inputClass}
          >
            <option value="">None</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-zinc-500">
            It starts from the kit&apos;s files and finishes the setup
            (installs, builds, checks).
          </span>
        </label>
      ) : null}

      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Making the plan…" : "Show the plan"}
      </button>
    </form>
  );
}
