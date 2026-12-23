"use client";

import { useActionState, useState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

import {
  modulesOf,
  type PolicyModule,
  type PolicyProblem,
  problemLine,
  SCOPES,
} from "@/lib/policies";

import {
  type FormState,
  type PolicySetRef,
  type PolicyVersionRef,
  checkPolicyVersionAction,
  createPolicySetAction,
  deprecatePolicyVersionAction,
  publishPolicyVersionAction,
  savePolicyVersionAction,
} from "./actions";

/** A new policy set: its name, what it's for and what it applies to. */
export function NewPolicySetForm({
  organizationId,
  projects,
  projectId,
}: {
  organizationId: string;
  /** The organization's active projects, for a project set. */
  projects: { id: string; name: string }[];
  /** The project chosen on the page, if any. */
  projectId?: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createPolicySetAction.bind(null, organizationId),
    {},
  );
  const start = state.values ?? {
    scope: projectId ? "project" : "organization",
    projectId: projectId ?? "",
  };
  const [scope, setScope] = useState(start.scope ?? "organization");
  return (
    <form action={action} className="space-y-3">
      <FormError error={state.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Name
          <input
            name="name"
            required
            maxLength={200}
            defaultValue={start.name}
            placeholder="No shell in production"
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Applies to
          <select
            name="scope"
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            className={inputClass}
          >
            {SCOPES.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}: {entry.hint}
              </option>
            ))}
          </select>
        </label>
      </div>
      {scope === "project" ? (
        <label className="block text-sm">
          Project
          <select
            key={start.projectId}
            name="projectId"
            required
            defaultValue={start.projectId}
            className={inputClass}
          >
            <option value="" disabled>
              Choose a project
            </option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="block text-sm">
        What it&apos;s for <span className="text-zinc-500">(optional)</span>
        <textarea
          name="description"
          rows={2}
          maxLength={2000}
          defaultValue={start.description}
          className={inputClass}
        />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create policy set"}
      </button>
    </form>
  );
}

/** OPA's verdict: passed, or each problem on a line. */
export function Problems({
  passed,
  problems,
}: {
  passed?: boolean;
  problems?: PolicyProblem[];
}) {
  if (passed) {
    return (
      <p
        role="status"
        className="text-sm text-emerald-700 dark:text-emerald-300"
      >
        OPA&apos;s checks pass.
      </p>
    );
  }
  if (!problems?.length) return null;
  return (
    <ul className="space-y-1 rounded-md bg-red-50 p-3 font-mono text-xs text-red-800 dark:bg-red-950/40 dark:text-red-300">
      {problems.map((problem, index) => (
        <li key={index} className="whitespace-pre-wrap">
          {problemLine(problem)}
        </li>
      ))}
    </ul>
  );
}

/**
 * A version's modules and params: a new draft (starting from the latest
 * version) or, with `versionId`, a draft changed in place. Saving checks it
 * with OPA and shows the problems.
 */
export function PolicyVersionForm({
  policySet,
  versionId,
  start: initial,
  submitLabel,
}: {
  policySet: PolicySetRef;
  versionId?: string;
  start: Record<string, string>;
  submitLabel: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    savePolicyVersionAction.bind(null, { ...policySet, versionId }),
    {},
  );
  const start = state.values ?? initial;
  return (
    // Keyed on what it starts from: a saved version starts the next one afresh.
    <form key={start.modules} action={action} className="space-y-3">
      <FormError error={state.error} />
      {state.notice ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-300"
        >
          {state.notice}
        </p>
      ) : null}
      <Problems problems={state.problems} />
      <ModulesEditor initial={modulesOf(start.modules)} />
      <label className="block text-sm">
        Params{" "}
        <span className="text-zinc-500">
          (JSON, at <code>data.policy.params</code>)
        </span>
        <textarea
          name="params"
          rows={4}
          defaultValue={start.params}
          spellCheck={false}
          className={`${inputClass} font-mono text-sm`}
        />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving and checking…" : submitLabel}
      </button>
    </form>
  );
}

/** The Rego modules, a path and a text each; sent as JSON in `modules`. */
function ModulesEditor({ initial }: { initial: PolicyModule[] }) {
  const [modules, setModules] = useState(
    initial.length ? initial : [{ path: "", content: "" }],
  );
  const change = (index: number, patch: Partial<PolicyModule>) =>
    setModules(
      modules.map((module, at) =>
        at === index ? { ...module, ...patch } : module,
      ),
    );
  return (
    <fieldset className="space-y-3 text-sm">
      <legend>
        Modules{" "}
        <span className="text-zinc-500">
          (Rego in packages under <code>policy</code>, answering{" "}
          <code>data.policy.&lt;input|tool_call|output&gt;.decision</code>;
          tests in <code>*_test.rego</code>)
        </span>
      </legend>
      <input type="hidden" name="modules" value={JSON.stringify(modules)} />
      {modules.map((module, index) => (
        <div
          key={index}
          className="space-y-2 rounded-md border border-zinc-200 p-3 dark:border-zinc-800"
        >
          <div className="flex items-center gap-2">
            <input
              aria-label={`Module ${index + 1}'s path`}
              value={module.path}
              onChange={(event) => change(index, { path: event.target.value })}
              placeholder="tool_call.rego"
              className={`${inputClass} font-mono`}
            />
            <button
              type="button"
              onClick={() =>
                setModules(modules.filter((_, at) => at !== index))
              }
              disabled={modules.length === 1}
              className={secondaryButtonClass}
            >
              Remove
            </button>
          </div>
          <textarea
            aria-label={`Module ${index + 1}'s Rego`}
            value={module.content}
            onChange={(event) => change(index, { content: event.target.value })}
            rows={Math.min(
              24,
              Math.max(6, module.content.split("\n").length + 1),
            )}
            spellCheck={false}
            className={`${inputClass} font-mono text-sm`}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => setModules([...modules, { path: "", content: "" }])}
        disabled={modules.length >= 100}
        className={secondaryButtonClass}
      >
        Add a module
      </button>
    </fieldset>
  );
}

/** Check, Publish and Deprecate for one version, as its status allows, with OPA's problems. */
export function PolicyVersionActions({
  version,
  status,
}: {
  version: PolicyVersionRef;
  status: "draft" | "published" | "deprecated";
}) {
  const [checked, check, checking] = useActionState<FormState>(
    checkPolicyVersionAction.bind(null, version),
    {},
  );
  const [published, publish, publishing] = useActionState<FormState>(
    publishPolicyVersionAction.bind(null, version),
    {},
  );
  const [deprecated, deprecate, deprecating] = useActionState<FormState>(
    deprecatePolicyVersionAction.bind(null, version),
    {},
  );
  const shown = published.problems ? published : checked;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <form action={check}>
          <button
            type="submit"
            disabled={checking}
            className={secondaryButtonClass}
          >
            {checking ? "Checking…" : "Check"}
          </button>
        </form>
        {status === "draft" ? (
          <form
            action={publish}
            onSubmit={(event) => {
              if (
                !confirm(
                  "Publish this version? It applies to runs at once (an agent set's, to agent versions that pin it), and the set's published version is deprecated.",
                )
              )
                event.preventDefault();
            }}
          >
            <button type="submit" disabled={publishing} className={buttonClass}>
              {publishing ? "Checking and publishing…" : "Publish"}
            </button>
          </form>
        ) : null}
        {status === "published" ? (
          <form
            action={deprecate}
            onSubmit={(event) => {
              if (
                !confirm(
                  "Deprecate this version? It stops applying to the organization's or project's runs; agent versions that pin it keep it.",
                )
              )
                event.preventDefault();
            }}
          >
            <button
              type="submit"
              disabled={deprecating}
              className={secondaryButtonClass}
            >
              {deprecating ? "Deprecating…" : "Deprecate"}
            </button>
          </form>
        ) : null}
      </div>
      <FormError error={published.error ?? checked.error ?? deprecated.error} />
      <Problems passed={shown.passed} problems={shown.problems} />
    </div>
  );
}
