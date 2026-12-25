"use client";

import { useActionState, useState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

import {
  addStepToText,
  definitionFromText,
  STEP_TYPES,
  stepOutline,
  definitionText,
  type StepType,
} from "@/lib/workflows";
import type { WorkflowDefinition } from "@/lib/api/kairos";
import type { CatalogueEvent } from "@/lib/automations";

import type { FormState } from "../actions";

import type { DefinitionFormState } from "./actions";
import { StepsEditor } from "./steps-editor";

type FormAction<S> = (state: S, form: FormData) => Promise<S>;

const hint = "text-xs text-zinc-500 dark:text-zinc-400";

/** A new workflow: its name and what it's for. */
export function NewWorkflowForm({ action }: { action: FormAction<FormState> }) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.values ?? {};
  return (
    <form action={formAction} className="space-y-3">
      <FormError error={state.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Name
          <input
            name="name"
            required
            defaultValue={values.name}
            placeholder="Release approval"
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          What it&apos;s for
          <input
            name="description"
            defaultValue={values.description}
            className={inputClass}
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create workflow"}
      </button>
    </form>
  );
}

/** A workflow's name and description. */
export function WorkflowDetailsForm({
  action,
  name,
  description,
}: {
  action: FormAction<FormState>;
  name: string;
  description: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.values ?? { name, description };
  return (
    <form action={formAction} className="space-y-3">
      <FormError error={state.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Name
          <input
            name="name"
            required
            defaultValue={values.name}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          What it&apos;s for
          <input
            name="description"
            defaultValue={values.description}
            className={inputClass}
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

/**
 * The definition editor: step by step (a form per step, `StepsEditor`) or
 * as JSON (with buttons adding a step of each type and the steps read back
 * as sentences). Both send the same JSON. Saving changes the draft or
 * makes a new one.
 */
export function DefinitionEditor({
  action,
  initial,
  agents,
  templates,
  events,
  isDraft,
}: {
  action: FormAction<DefinitionFormState>;
  initial: string;
  agents: { id: string; name: string }[];
  templates: { id: string; name: string }[];
  events: CatalogueEvent[];
  /** Whether saving changes a draft in place. */
  isDraft: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [text, setText] = useState(state.values?.definition ?? initial);
  const startParsed = definitionFromText(text);
  const [mode, setMode] = useState<"steps" | "json">(
    "error" in startParsed ? "json" : "steps",
  );
  const [definition, setDefinition] = useState<WorkflowDefinition | null>(
    "error" in startParsed ? null : startParsed.definition,
  );
  // Remounts the step forms when the definition comes back from the JSON.
  const [generation, setGeneration] = useState(0);
  const [modeError, setModeError] = useState<string | null>(null);

  const toSteps = () => {
    const parsed = definitionFromText(text);
    if ("error" in parsed) {
      setModeError(`${parsed.error} Fix it here first.`);
      return;
    }
    setModeError(null);
    setDefinition(parsed.definition);
    setGeneration(generation + 1);
    setMode("steps");
  };
  const toJson = () => {
    if (definition) setText(definitionText(definition));
    setModeError(null);
    setMode("json");
  };

  return (
    <form action={formAction} className="space-y-3">
      <div
        role="tablist"
        aria-label="Edit the definition"
        className="flex gap-1 text-sm"
      >
        {(
          [
            ["steps", "Step by step"],
            ["json", "JSON"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            onClick={value === "steps" ? toSteps : toJson}
            className={`rounded-md px-3 py-1 ${
              mode === value
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {modeError ? <FormError error={modeError} /> : null}
      {mode === "steps" && definition ? (
        <>
          <input
            type="hidden"
            name="definition"
            value={definitionText(definition)}
          />
          <StepsEditor
            key={generation}
            definition={definition}
            onChange={setDefinition}
            options={{ agents, templates, events }}
          />
        </>
      ) : (
        <JsonDefinition text={text} setText={setText} agents={agents} />
      )}
      <FormError error={state.error} />
      {state.problems?.length ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-red-700 dark:text-red-300">
          {state.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      {state.saved ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-300"
        >
          {state.saved}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="publish" />
          Publish it (runs start the published version)
        </label>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending
            ? "Saving…"
            : isDraft
              ? "Save the draft"
              : "Save as a new version"}
        </button>
      </div>
    </form>
  );
}

/** The definition as JSON, buttons adding a step of each type, and the steps as sentences. */
function JsonDefinition({
  text,
  setText,
  agents,
}: {
  text: string;
  setText: (text: string) => void;
  agents: { id: string; name: string }[];
}) {
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [addError, setAddError] = useState<string | null>(null);
  const parsed = definitionFromText(text);

  const add = (type: StepType) => {
    const added = addStepToText(text, type, agentId || undefined);
    if ("error" in added) {
      setAddError(added.error);
      return;
    }
    setAddError(null);
    setText(added.text);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-zinc-600 dark:text-zinc-400">Add a step:</span>
        {STEP_TYPES.map(({ type, label, hint: what }) => (
          <button
            key={type}
            type="button"
            title={what}
            onClick={() => add(type)}
            className="rounded-md border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            + {label}
          </button>
        ))}
        {agents.length > 0 ? (
          <label className="ml-auto flex items-center gap-1 text-xs">
            Task steps by
            <select
              value={agentId}
              onChange={(event) => setAgentId(event.target.value)}
              className="rounded-md border border-zinc-300 bg-transparent px-1 py-0.5 dark:border-zinc-700"
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
              <option value="">the agent the work was assigned to</option>
            </select>
          </label>
        ) : null}
      </div>
      {addError ? <FormError error={addError} /> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <label className="block text-sm">
          Definition (JSON)
          <textarea
            name="definition"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={28}
            spellCheck={false}
            className={`${inputClass} font-mono text-xs`}
          />
          <span className={hint}>
            Steps name where they go next (<code>next</code>,{" "}
            <code>onFailure</code>, <code>onRejected</code>,{" "}
            <code>onTimeout</code>, a branch&apos;s cases); none ends the run.
            Texts and conditions use <code>{"{{trigger.input.<name>}}"}</code>,{" "}
            <code>{"{{trigger.*}}"}</code> of the automation that starts it,{" "}
            <code>{"{{steps.<key>.<result>}}"}</code> and{" "}
            <code>{"{{run.id}}"}</code>.
          </span>
        </label>
        <div className="space-y-2 text-sm">
          <p className="font-medium">How it reads</p>
          {"error" in parsed ? (
            <p className="text-amber-700 dark:text-amber-300">{parsed.error}</p>
          ) : (
            <StepList definitionText={text} />
          )}
        </div>
      </div>
    </>
  );
}

/** The steps of a definition as sentences, in the order they're reached. */
export function StepList({ definitionText }: { definitionText: string }) {
  const parsed = definitionFromText(definitionText);
  if ("error" in parsed) return null;
  const outline = stepOutline(parsed.definition);
  if (outline.length === 0) {
    return <p className={hint}>No steps yet.</p>;
  }
  return (
    <ol className="space-y-2">
      {outline.map((step) => (
        <li
          key={step.key}
          className={`rounded-md border p-2 ${
            step.reachable
              ? "border-zinc-200 dark:border-zinc-800"
              : "border-amber-300 dark:border-amber-800"
          }`}
        >
          <p>
            <span className="font-mono text-xs">{step.key}</span>{" "}
            <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs dark:bg-zinc-800">
              {step.type}
            </span>
            {step.key === parsed.definition.start ? (
              <span className="ml-1 text-xs text-emerald-700 dark:text-emerald-300">
                start
              </span>
            ) : null}
            {step.reachable ? null : (
              <span className="ml-1 text-xs text-amber-700 dark:text-amber-300">
                never reached
              </span>
            )}
          </p>
          <p className="text-zinc-700 dark:text-zinc-300">{step.summary}</p>
          {step.exits.length ? (
            <ul className={hint}>
              {step.exits.map((exit) => (
                <li key={exit.label}>
                  {exit.label} → {exit.to ?? "the run ends"}
                  {exit.to && !(exit.to in parsed.definition.steps) ? (
                    <span className="text-red-600 dark:text-red-400">
                      {" "}
                      (no such step)
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** Starts the published version by hand: inputs, the service account its tasks run as, a repository. */
export function StartRunForm({
  action,
  inputs,
  serviceAccounts,
  repositories,
}: {
  action: FormAction<FormState>;
  /** `name=` lines for the inputs the published version uses. */
  inputs: string;
  serviceAccounts: { id: string; name: string }[];
  repositories: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.values ?? { inputs };
  return (
    <form action={formAction} className="space-y-3">
      <FormError error={state.error} />
      <label className="block text-sm">
        Inputs
        <textarea
          name="inputs"
          rows={Math.max(2, inputs.split("\n").length + 1)}
          defaultValue={values.inputs}
          placeholder="name=value"
          className={`${inputClass} font-mono text-xs`}
        />
        <span className={hint}>
          One <code>name=value</code> per line, its{" "}
          <code>{"{{trigger.input.<name>}}"}</code>.
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Its tasks run as
          <select
            key={values.serviceAccountId}
            name="serviceAccountId"
            defaultValue={values.serviceAccountId ?? ""}
            className={inputClass}
          >
            <option value="">The workflow&apos;s own service account</option>
            {serviceAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Repository
          <select
            key={values.repositoryLinkId}
            name="repositoryLinkId"
            defaultValue={values.repositoryLinkId ?? ""}
            className={inputClass}
          >
            <option value="">None</option>
            {repositories.map((repository) => (
              <option key={repository.id} value={repository.id}>
                {repository.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Starting…" : "Start a run"}
      </button>
    </form>
  );
}

/** Approve or reject a waiting approval, with an optional comment. */
export function ApprovalForm({ action }: { action: FormAction<FormState> }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-2">
      <FormError error={state.error} />
      <label className="block text-sm">
        Comment
        <textarea
          name="comment"
          rows={2}
          defaultValue={state.values?.comment}
          className={inputClass}
        />
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          name="decision"
          value="approve"
          disabled={pending}
          className={buttonClass}
        >
          Approve
        </button>
        <button
          type="submit"
          name="decision"
          value="reject"
          disabled={pending}
          className={secondaryButtonClass}
        >
          Reject
        </button>
      </div>
    </form>
  );
}
