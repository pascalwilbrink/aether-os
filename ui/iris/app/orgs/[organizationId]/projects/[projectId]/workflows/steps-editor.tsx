"use client";

import { useState } from "react";

import { inputClass } from "@aether-os/design";

import { ConditionEditor } from "@/app/components/condition-editor";
import type {
  WorkflowCondition,
  WorkflowDefinition,
  WorkflowStep,
} from "@/lib/api/kairos";
import type { CatalogueEvent } from "@/lib/automations";
import {
  addStepAfter,
  DURATION_UNITS,
  durationOf,
  durationParts,
  fieldSuggestions,
  inputsFromText,
  removeStep,
  renameStep,
  replaceStep,
  STEP_TYPES,
  stepExits,
  stepOutline,
  stepSummary,
  withExit,
  type DurationUnit,
  type StepType,
} from "@/lib/workflows";

const hint = "text-xs text-zinc-500 dark:text-zinc-400";
const small = `${inputClass} w-auto`;

export interface StepsEditorOptions {
  agents: { id: string; name: string }[];
  templates: { id: string; name: string }[];
  events: CatalogueEvent[];
}

type Step<T extends StepType> = Extract<WorkflowStep, { type: T }>;
type OnStep<T extends StepType> = (step: Step<T>) => void;

/**
 * The definition as a list of steps, in the order they're reached, each
 * with a form for its type and where it goes next; steps are added after
 * one (slotted into the chain), renamed (everything naming them follows)
 * and removed (what went to them goes on where they went).
 */
export function StepsEditor({
  definition,
  onChange,
  options,
}: {
  definition: WorkflowDefinition;
  onChange: (definition: WorkflowDefinition) => void;
  options: StepsEditorOptions;
}) {
  const [open, setOpen] = useState<string | null>(definition.start || null);
  const outline = stepOutline(definition);
  const keys = Object.keys(definition.steps);

  const add = (type: StepType, after: string | null) => {
    const added = addStepAfter(definition, type, after, options.agents[0]?.id);
    onChange(added.definition);
    setOpen(added.key);
  };

  return (
    <div className="space-y-3">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        The run starts at
        <select
          value={definition.start}
          onChange={(event) =>
            onChange({ ...definition, start: event.target.value })
          }
          className={small}
        >
          {keys.length === 0 ? <option value="">no steps yet</option> : null}
          {keys.map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </select>
      </label>
      {outline.length === 0 ? (
        <p className={hint}>No steps yet: add the first.</p>
      ) : null}
      <ol className="space-y-3">
        {outline.map(({ key, reachable }, index) => (
          <li key={key}>
            <StepCard
              stepKey={key}
              number={index + 1}
              definition={definition}
              reachable={reachable}
              open={open === key}
              onToggle={() => setOpen(open === key ? null : key)}
              onChange={onChange}
              onRenamed={(to) => setOpen(to)}
              options={options}
            />
            <AddStep
              label="Add a step after this"
              onAdd={(type) => add(type, key)}
            />
          </li>
        ))}
      </ol>
      {outline.length === 0 ? (
        <AddStep label="Add the first step" onAdd={(type) => add(type, null)} />
      ) : (
        <AddStep
          label="Add a step not connected yet"
          onAdd={(type) => add(type, null)}
        />
      )}
    </div>
  );
}

function AddStep({
  label,
  onAdd,
}: {
  label: string;
  onAdd: (type: StepType) => void;
}) {
  const [type, setType] = useState<StepType>("task");
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 pl-4 text-xs">
      <span className="text-zinc-500">{label}:</span>
      <select
        aria-label="Step type"
        value={type}
        onChange={(event) => setType(event.target.value as StepType)}
        className="rounded-md border border-zinc-300 bg-transparent px-1 py-0.5 dark:border-zinc-700"
      >
        {STEP_TYPES.map((entry) => (
          <option key={entry.type} value={entry.type}>
            {entry.label}: {entry.hint}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => onAdd(type)}
        className="rounded-md border border-zinc-300 px-2 py-0.5 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
      >
        + Add
      </button>
    </div>
  );
}

function StepCard({
  stepKey,
  number,
  definition,
  reachable,
  open,
  onToggle,
  onChange,
  onRenamed,
  options,
}: {
  stepKey: string;
  number: number;
  definition: WorkflowDefinition;
  reachable: boolean;
  open: boolean;
  onToggle: () => void;
  onChange: (definition: WorkflowDefinition) => void;
  onRenamed: (key: string) => void;
  options: StepsEditorOptions;
}) {
  const step = definition.steps[stepKey];
  const set = (changed: WorkflowStep) =>
    onChange(replaceStep(definition, stepKey, changed));
  const fields = fieldSuggestions(definition, stepKey, options.events);
  return (
    <div
      className={`rounded-md border ${
        reachable
          ? "border-zinc-200 dark:border-zinc-800"
          : "border-amber-300 dark:border-amber-800"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-start gap-2 p-3 text-left text-sm"
      >
        <span className="text-xs text-zinc-500">{number}.</span>
        <span className="min-w-0 flex-1">
          <span className="font-mono text-xs">{stepKey}</span>{" "}
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs dark:bg-zinc-800">
            {step.type}
          </span>
          {stepKey === definition.start ? (
            <span className="ml-1 text-xs text-emerald-700 dark:text-emerald-300">
              start
            </span>
          ) : null}
          {reachable ? null : (
            <span className="ml-1 text-xs text-amber-700 dark:text-amber-300">
              never reached
            </span>
          )}
          <span className="mt-1 block text-zinc-700 dark:text-zinc-300">
            {stepSummary(step)}
          </span>
        </span>
        <span className="text-xs text-zinc-500">{open ? "Close" : "Edit"}</span>
      </button>
      {open ? (
        <div className="space-y-4 border-t border-zinc-200 p-3 dark:border-zinc-800">
          <KeyField
            stepKey={stepKey}
            onRename={(to) => {
              const renamed = renameStep(definition, stepKey, to);
              if ("error" in renamed) return renamed.error;
              onChange(renamed.definition);
              onRenamed(to);
              return null;
            }}
          />
          <StepFields
            step={step}
            onChange={set}
            options={options}
            fields={fields}
            listId={`fields-${stepKey}`}
            keys={Object.keys(definition.steps).filter(
              (key) => key !== stepKey,
            )}
          />
          <Exits
            stepKey={stepKey}
            step={step}
            keys={Object.keys(definition.steps)}
            onChange={set}
          />
          <button
            type="button"
            onClick={() => onChange(removeStep(definition, stepKey))}
            className="text-xs text-red-700 underline dark:text-red-300"
          >
            Remove this step
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The step's key, renamed when it's left (or on Enter). */
function KeyField({
  stepKey,
  onRename,
}: {
  stepKey: string;
  onRename: (to: string) => string | null;
}) {
  const [value, setValue] = useState(stepKey);
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    if (value === stepKey) return;
    const problem = onRename(value.trim());
    setError(problem);
  };
  return (
    <label className="block text-sm">
      Its name
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        spellCheck={false}
        className={`${inputClass} font-mono`}
      />
      <span className={error ? "text-xs text-red-700 dark:text-red-300" : hint}>
        {error ??
          "Other steps name it to go to it; its results are steps.<name>.…"}
      </span>
    </label>
  );
}

/** Where the step goes, an exit each: another step, or the run ends. */
function Exits({
  stepKey,
  step,
  keys,
  onChange,
}: {
  stepKey: string;
  step: WorkflowStep;
  keys: string[];
  onChange: (step: WorkflowStep) => void;
}) {
  const exits = stepExits(step);
  if (exits.length === 0) return null;
  const ends: Record<string, string> = {
    next: "the run (or its branch) ends, succeeded",
    otherwise: "the run (or its branch) ends, succeeded",
    onFailure: "the run (or its branch) fails",
    onRejected: "the run (or its branch) fails",
    onTimeout: "the run (or its branch) fails",
  };
  return (
    <fieldset className="space-y-2 text-sm">
      <legend className="font-medium">Then</legend>
      {exits.map((exit) => {
        const isCase = exit.field.startsWith("case:");
        const isBranch = exit.field.startsWith("branch:");
        const missing =
          exit.to !== null && exit.to !== "" && !keys.includes(exit.to);
        return (
          <label key={exit.field} className="flex flex-wrap items-center gap-2">
            <span className="min-w-28 text-zinc-600 dark:text-zinc-400">
              {isCase
                ? `case ${Number(exit.field.slice(5)) + 1}`
                : isBranch
                  ? `${exit.label} starts at`
                  : exit.label}
            </span>
            →
            <select
              value={exit.to ?? ""}
              onChange={(event) =>
                onChange(withExit(step, exit.field, event.target.value || null))
              }
              className={small}
            >
              <option value="">
                {isCase
                  ? "choose a step"
                  : isBranch
                    ? "remove this branch"
                    : ends[exit.field]}
              </option>
              {missing ? (
                <option value={exit.to ?? ""}>{exit.to} (no such step)</option>
              ) : null}
              {keys
                .filter((key) => key !== stepKey)
                .map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
            </select>
          </label>
        );
      })}
    </fieldset>
  );
}

function StepFields({
  step,
  onChange,
  options,
  fields,
  listId,
  keys,
}: {
  step: WorkflowStep;
  onChange: (step: WorkflowStep) => void;
  options: StepsEditorOptions;
  fields: { name: string; description?: string }[];
  listId: string;
  keys: string[];
}) {
  switch (step.type) {
    case "task":
      return <TaskFields step={step} onChange={onChange} options={options} />;
    case "approval":
      return <ApprovalFields step={step} onChange={onChange} />;
    case "wait":
      return (
        <DurationField
          label="Wait for"
          value={step.duration}
          required
          onChange={(duration) =>
            onChange({ ...step, duration: duration ?? "PT1H" })
          }
        />
      );
    case "event":
      return (
        <EventFields
          step={step}
          onChange={onChange}
          events={options.events}
          listId={listId}
        />
      );
    case "branch":
      return (
        <BranchFields
          step={step}
          onChange={onChange}
          fields={fields}
          listId={listId}
        />
      );
    case "work":
      return (
        <WorkFields step={step} onChange={onChange} agents={options.agents} />
      );
    case "end":
      return <EndFields step={step} onChange={onChange} />;
    case "parallel":
      return <ParallelFields step={step} onChange={onChange} keys={keys} />;
  }
}

/**
 * A parallel step's join, and its branches: each starts at a step of its
 * own (chosen under Then), and a branch's steps belong to it alone.
 */
function ParallelFields({
  step,
  onChange,
  keys,
}: {
  step: Step<"parallel">;
  onChange: OnStep<"parallel">;
  keys: string[];
}) {
  const free = keys.filter((key) => !step.branches.includes(key));
  return (
    <div className="space-y-3 text-sm">
      <label className="block">
        Goes on
        <select
          value={step.join ?? "all"}
          onChange={(event) =>
            onChange({ ...step, join: event.target.value as "all" | "any" })
          }
          className={inputClass}
        >
          <option value="all">
            once every branch succeeded (one failing fails it)
          </option>
          <option value="any">
            once one branch succeeded (fails when all did)
          </option>
        </select>
      </label>
      {step.branches.length < 10 ? (
        <label className="block">
          Add a branch starting at
          <select
            value=""
            onChange={(event) =>
              event.target.value &&
              onChange({
                ...step,
                branches: [...step.branches, event.target.value],
              })
            }
            className={inputClass}
          >
            <option value="">choose a step</option>
            {free.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <p className={hint}>
        Each branch runs on by its steps&apos; own Then; a step with nowhere to
        go ends its branch. Once the step goes on, whatever still runs in the
        other branches is cancelled. 2 to 10 branches.
      </p>
    </div>
  );
}

const TEXT_HINT =
  "Texts can use {{trigger.input.<name>}}, the {{trigger.*}} fields of the automation that starts it, {{steps.<name>.<result>}} and {{run.id}}.";

function TaskFields({
  step,
  onChange,
  options,
}: {
  step: Step<"task">;
  onChange: OnStep<"task">;
  options: StepsEditorOptions;
}) {
  const fromTemplate = Boolean(step.template);
  const task = step.task ?? { title: "", instructions: "" };
  const template = step.template ?? {
    templateId: options.templates[0]?.id ?? "",
  };
  const [inputs, setInputs] = useState(
    Object.entries(step.template?.inputs ?? {})
      .map(([name, value]) => `${name}=${value}`)
      .join("\n"),
  );
  const [inputsError, setInputsError] = useState<string | null>(null);
  const setKind = (kind: "task" | "template") => {
    const rest: Step<"task"> = { ...step };
    delete rest.task;
    delete rest.template;
    onChange(
      kind === "task"
        ? {
            ...rest,
            task: {
              ...task,
              title: task.title || "What the agent does",
              instructions: task.instructions || "How.",
            },
          }
        : { ...rest, template },
    );
  };
  const needsApproval = step.reviewArtifactKinds?.includes("*") ?? false;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-1">
          <input
            type="radio"
            checked={!fromTemplate}
            onChange={() => setKind("task")}
          />
          A task written here
        </label>
        <label className="flex items-center gap-1">
          <input
            type="radio"
            checked={fromTemplate}
            onChange={() => setKind("template")}
          />
          From a task template
        </label>
      </div>
      {fromTemplate ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              Template
              <select
                value={template.templateId}
                onChange={(event) =>
                  onChange({
                    ...step,
                    template: { ...template, templateId: event.target.value },
                  })
                }
                className={inputClass}
              >
                {options.templates.length === 0 ? (
                  <option value="">no templates</option>
                ) : null}
                {template.templateId &&
                !options.templates.some(
                  ({ id }) => id === template.templateId,
                ) ? (
                  <option value={template.templateId}>
                    {template.templateId}
                  </option>
                ) : null}
                {options.templates.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Version <span className="text-zinc-500">(empty: its latest)</span>
              <input
                type="number"
                min={1}
                value={template.version ?? ""}
                onChange={(event) => {
                  const version = event.target.value
                    ? Number(event.target.value)
                    : null;
                  const next = { ...template };
                  if (version) next.version = version;
                  else delete next.version;
                  onChange({ ...step, template: next });
                }}
                className={inputClass}
              />
            </label>
          </div>
          <label className="block">
            Inputs
            <textarea
              rows={3}
              value={inputs}
              onChange={(event) => {
                setInputs(event.target.value);
                const parsed = inputsFromText(event.target.value);
                if ("error" in parsed) {
                  setInputsError(parsed.error);
                  return;
                }
                setInputsError(null);
                const next = { ...template };
                if (Object.keys(parsed.inputs).length)
                  next.inputs = parsed.inputs;
                else delete next.inputs;
                onChange({ ...step, template: next });
              }}
              placeholder="name=value"
              className={`${inputClass} font-mono text-xs`}
            />
            <span
              className={
                inputsError ? "text-xs text-red-700 dark:text-red-300" : hint
              }
            >
              {inputsError ?? `One name=value per line. ${TEXT_HINT}`}
            </span>
          </label>
        </>
      ) : (
        <>
          <label className="block">
            Agent
            <select
              value={task.agentId ?? ""}
              onChange={(event) => {
                const next = { ...task };
                if (event.target.value) next.agentId = event.target.value;
                else delete next.agentId;
                onChange({ ...step, task: next });
              }}
              className={inputClass}
            >
              {task.agentId &&
              !options.agents.some(({ id }) => id === task.agentId) ? (
                <option value={task.agentId}>{task.agentId}</option>
              ) : null}
              {options.agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
              <option value="">
                The agent the work was assigned to (runs Ergon&apos;s work
                starts)
              </option>
            </select>
          </label>
          <label className="block">
            Title
            <input
              value={task.title}
              onChange={(event) =>
                onChange({
                  ...step,
                  task: { ...task, title: event.target.value },
                })
              }
              className={inputClass}
            />
          </label>
          <label className="block">
            Instructions
            <textarea
              rows={4}
              value={task.instructions}
              onChange={(event) =>
                onChange({
                  ...step,
                  task: { ...task, instructions: event.target.value },
                })
              }
              className={inputClass}
            />
            <span className={hint}>{TEXT_HINT}</span>
          </label>
        </>
      )}
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={step.workInRepository ?? true}
            onChange={(event) =>
              onChange({ ...step, workInRepository: event.target.checked })
            }
          />
          Works in the run&apos;s repository
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={needsApproval}
            onChange={(event) => {
              const next = { ...step };
              if (event.target.checked) next.reviewArtifactKinds = ["*"];
              else delete next.reviewArtifactKinds;
              onChange(next);
            }}
          />
          Everything it produces needs approval
        </label>
      </div>
    </div>
  );
}

function ApprovalFields({
  step,
  onChange,
}: {
  step: Step<"approval">;
  onChange: OnStep<"approval">;
}) {
  return (
    <div className="space-y-3 text-sm">
      <label className="block">
        What to approve
        <input
          value={step.title}
          onChange={(event) => onChange({ ...step, title: event.target.value })}
          className={inputClass}
        />
      </label>
      <label className="block">
        Instructions for the approver
        <textarea
          rows={3}
          value={step.instructions ?? ""}
          onChange={(event) => {
            const next = { ...step };
            if (event.target.value) next.instructions = event.target.value;
            else delete next.instructions;
            onChange(next);
          }}
          className={inputClass}
        />
        <span className={hint}>
          People with task:approve in the project decide. {TEXT_HINT}
        </span>
      </label>
      <DurationField
        label="Times out after"
        value={step.timeout ?? null}
        onChange={(timeout) => onChange(withTimeout(step, timeout))}
      />
    </div>
  );
}

/** A timeout set, or taken off with the exit it had. */
function withTimeout<S extends Step<"approval"> | Step<"event">>(
  step: S,
  timeout: string | null,
): S {
  const next = { ...step };
  if (timeout) next.timeout = timeout;
  else {
    delete next.timeout;
    delete next.onTimeout;
  }
  return next;
}

function EventFields({
  step,
  onChange,
  events,
  listId,
}: {
  step: Step<"event">;
  onChange: OnStep<"event">;
  events: CatalogueEvent[];
  listId: string;
}) {
  const entry = events.find(({ event }) => event === step.event);
  const groups = new Map<string, CatalogueEvent[]>();
  for (const event of events)
    groups.set(event.service, [...(groups.get(event.service) ?? []), event]);
  return (
    <div className="space-y-3 text-sm">
      <label className="block">
        Wait for
        {events.length ? (
          <select
            value={step.event}
            onChange={(event) =>
              onChange({ ...step, event: event.target.value })
            }
            className={inputClass}
          >
            {entry ? null : <option value={step.event}>{step.event}</option>}
            {[...groups].map(([service, entries]) => (
              <optgroup key={service} label={service}>
                {entries.map((option) => (
                  <option key={option.event} value={option.event}>
                    {option.summary} ({option.event})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        ) : (
          <input
            value={step.event}
            onChange={(event) =>
              onChange({ ...step, event: event.target.value })
            }
            className={`${inputClass} font-mono`}
          />
        )}
        <span className={hint}>
          {events.length
            ? "One of the project's events, from Kairos's catalogue."
            : "Kairos's catalogue couldn't be read: write the event's name."}
        </span>
      </label>
      <ConditionEditor
        key={step.event}
        start={step.when ? JSON.stringify(step.when) : ""}
        onChange={(json) => {
          const parsed = parsedCondition(json);
          if (parsed === undefined) return;
          const next = { ...step };
          if (parsed) next.when = parsed;
          else delete next.when;
          onChange(next);
        }}
        fields={entry?.fields ?? []}
        listId={listId}
        legend="Only an event where"
        emptyHint="the first such event"
        fieldsHint={`Over the event's own fields${
          entry ? ` (${entry.fields.map(({ name }) => name).join(", ")})` : ""
        }, compared as text; a value may use {{trigger.*}} or {{steps.<name>.<result>}}, filled in when the step starts.`}
      />
      <DurationField
        label="Times out after"
        value={step.timeout ?? null}
        onChange={(timeout) => onChange(withTimeout(step, timeout))}
      />
    </div>
  );
}

/** A condition from the editor's JSON: null for none, undefined while it isn't valid. */
function parsedCondition(json: string): WorkflowCondition | null | undefined {
  if (!json.trim()) return null;
  try {
    const value: unknown = JSON.parse(json);
    if (value === null) return null;
    return typeof value === "object" && !Array.isArray(value)
      ? (value as WorkflowCondition)
      : undefined;
  } catch {
    return undefined;
  }
}

function BranchFields({
  step,
  onChange,
  fields,
  listId,
}: {
  step: Step<"branch">;
  onChange: OnStep<"branch">;
  fields: { name: string; description?: string }[];
  listId: string;
}) {
  // Remounts the condition editors when a case is removed (their rows are their own).
  const [generation, setGeneration] = useState(0);
  return (
    <div className="space-y-3 text-sm">
      <p className={hint}>
        It goes the way of the first case that holds (the cases&apos; steps are
        chosen under Then), else otherwise.
      </p>
      {step.cases.map((branchCase, index) => (
        <div
          key={`${generation}:${index}`}
          className="space-y-2 rounded-md bg-zinc-50 p-2 dark:bg-zinc-900"
        >
          <ConditionEditor
            start={JSON.stringify(branchCase.when)}
            onChange={(json) => {
              const parsed = parsedCondition(json);
              if (parsed === undefined) return;
              onChange({
                ...step,
                cases: step.cases.map((other, at) =>
                  at === index
                    ? { ...other, when: parsed ?? { field: "", exists: true } }
                    : other,
                ),
              });
            }}
            fields={fields}
            listId={`${listId}-${index}`}
            legend={`Case ${index + 1}: when`}
            emptyHint="add a test: a case needs one"
            fieldsHint="Fields such as steps.<name>.outcome, trigger.input.<name> or the trigger's (trigger.workItem.id, …), compared as text."
          />
          {step.cases.length > 1 ? (
            <button
              type="button"
              onClick={() => {
                onChange({
                  ...step,
                  cases: step.cases.filter((_, at) => at !== index),
                });
                setGeneration(generation + 1);
              }}
              className="text-xs underline"
            >
              Remove this case
            </button>
          ) : null}
        </div>
      ))}
      {step.cases.length < 20 ? (
        <button
          type="button"
          onClick={() =>
            onChange({
              ...step,
              cases: [
                ...step.cases,
                { when: { field: "", equals: "" }, next: "" },
              ],
            })
          }
          className="text-xs underline"
        >
          Add a case
        </button>
      ) : null}
    </div>
  );
}

const WORK_TYPES = [
  "task",
  "bug",
  "feature",
  "incident",
  "research",
  "improvement",
  "review",
  "initiative",
] as const;
const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const WORK_ACTIONS = [
  "plan",
  "defer",
  "start",
  "stop",
  "submit",
  "request_changes",
  "approve",
  "complete",
  "cancel",
  "reopen",
] as const;

type WorkCreate = NonNullable<Step<"work">["create"]>;
type WorkTransition = NonNullable<Step<"work">["transition"]>;
type WorkAssign = NonNullable<Step<"work">["assign"]>;
type WorkKind = "create" | "transition" | "assign";

const WORK_KINDS: { kind: WorkKind; label: string }[] = [
  { kind: "create", label: "Create a work item" },
  { kind: "transition", label: "Move a work item" },
  { kind: "assign", label: "Assign a work item" },
];

function WorkFields({
  step,
  onChange,
  agents,
}: {
  step: Step<"work">;
  onChange: OnStep<"work">;
  agents: { id: string; name: string }[];
}) {
  const kind: WorkKind = step.transition
    ? "transition"
    : step.assign
      ? "assign"
      : "create";
  const setKind = (next: WorkKind) => {
    const rest: Step<"work"> = { ...step };
    delete rest.create;
    delete rest.transition;
    delete rest.assign;
    onChange(
      next === "create"
        ? { ...rest, create: { type: "task", title: "Follow up" } }
        : next === "transition"
          ? { ...rest, transition: { action: "complete" } }
          : {
              ...rest,
              assign: {
                assignee: { kind: "agent", id: agents[0]?.id ?? "" },
              },
            },
    );
  };
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap gap-4">
        {WORK_KINDS.map((option) => (
          <label key={option.kind} className="flex items-center gap-1">
            <input
              type="radio"
              checked={kind === option.kind}
              onChange={() => setKind(option.kind)}
            />
            {option.label}
          </label>
        ))}
      </div>
      {kind === "create" ? (
        <WorkCreateFields
          create={step.create ?? { type: "task", title: "" }}
          onChange={(create) => onChange({ ...step, create })}
        />
      ) : kind === "transition" ? (
        <WorkTransitionFields
          transition={step.transition ?? { action: "complete" }}
          onChange={(transition) => onChange({ ...step, transition })}
        />
      ) : (
        <WorkAssignFields
          assign={step.assign ?? { assignee: { kind: "agent", id: "" } }}
          agents={agents}
          onChange={(assign) => onChange({ ...step, assign })}
        />
      )}
    </div>
  );
}

const ASSIGNEE_KINDS: WorkAssign["assignee"]["kind"][] = [
  "agent",
  "person",
  "team",
  "council",
];
const ROLES: NonNullable<WorkAssign["role"]>[] = [
  "responsible",
  "contributor",
  "reviewer",
  "observer",
];

/**
 * Who a work step assigns: an agent picked from the project's (or a field
 * such as `{{trigger.agent.id}}`), or a person's, team's or council's ID.
 */
function WorkAssignFields({
  assign,
  agents,
  onChange,
}: {
  assign: WorkAssign;
  agents: { id: string; name: string }[];
  onChange: (assign: WorkAssign) => void;
}) {
  const { assignee } = assign;
  const listId = "work-assign-agents";
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          Assign
          <select
            value={assignee.kind}
            onChange={(event) => {
              const kind = event.target.value as typeof assignee.kind;
              const next = { ...assignee, kind };
              if (kind !== "agent") delete next.versionId;
              onChange({ ...assign, assignee: next });
            }}
            className={inputClass}
          >
            {ASSIGNEE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
        </label>
        <label className="block sm:col-span-2">
          {assignee.kind === "agent" ? "Agent" : `The ${assignee.kind}'s ID`}
          <input
            value={assignee.id}
            list={assignee.kind === "agent" ? listId : undefined}
            onChange={(event) =>
              onChange({
                ...assign,
                assignee: { ...assignee, id: event.target.value },
              })
            }
            placeholder={
              assignee.kind === "agent" ? "{{trigger.agent.id}}" : "an ID"
            }
            className={`${inputClass} font-mono`}
          />
          {assignee.kind === "agent" ? (
            <datalist id={listId}>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </datalist>
          ) : null}
          {assignee.kind === "agent" && assignee.id ? (
            <span className={hint}>
              {agents.find(({ id }) => id === assignee.id)?.name ??
                "Filled in when the step runs."}
            </span>
          ) : null}
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          As
          <select
            value={assign.role ?? "responsible"}
            onChange={(event) =>
              onChange({
                ...assign,
                role: event.target.value as WorkAssign["role"],
              })
            }
            className={inputClass}
          >
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Work item{" "}
          <span className="text-zinc-500">(empty: the run&apos;s)</span>
          <input
            value={assign.workItemId ?? ""}
            onChange={(event) =>
              onChange(optional(assign, "workItemId", event.target.value))
            }
            placeholder="{{steps.<name>.workItemId}}"
            className={`${inputClass} font-mono`}
          />
        </label>
      </div>
      <label className="block">
        Why <span className="text-zinc-500">(optional)</span>
        <input
          value={assign.reason ?? ""}
          onChange={(event) =>
            onChange(optional(assign, "reason", event.target.value))
          }
          className={inputClass}
        />
      </label>
      <p className={hint}>
        A new responsible one replaces the current one. An agent made
        responsible is started by the project&apos;s automations for assigned
        work, never by the one running this workflow.
      </p>
    </div>
  );
}

/** An optional text field: left out of the object when empty. */
function optional<T extends object, K extends keyof T>(
  object: T,
  key: K,
  value: string,
): T {
  const next = { ...object };
  if (value) next[key] = value as T[K];
  else delete next[key];
  return next;
}

function WorkCreateFields({
  create,
  onChange,
}: {
  create: WorkCreate;
  onChange: (create: WorkCreate) => void;
}) {
  const [criteria, setCriteria] = useState(
    (create.acceptanceCriteria ?? []).join("\n"),
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          Kind
          <select
            value={create.type}
            onChange={(event) =>
              onChange({
                ...create,
                type: event.target.value as WorkCreate["type"],
              })
            }
            className={inputClass}
          >
            {WORK_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Priority
          <select
            value={create.priority ?? ""}
            onChange={(event) =>
              onChange(optional(create, "priority", event.target.value))
            }
            className={inputClass}
          >
            <option value="">Ergon&apos;s default</option>
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {priority}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Starts in
          <select
            value={create.status ?? "backlog"}
            onChange={(event) =>
              onChange({
                ...create,
                status: event.target.value as "backlog" | "todo",
              })
            }
            className={inputClass}
          >
            <option value="backlog">backlog</option>
            <option value="todo">to do</option>
          </select>
        </label>
      </div>
      <label className="block">
        Title
        <input
          value={create.title}
          onChange={(event) =>
            onChange({ ...create, title: event.target.value })
          }
          className={inputClass}
        />
      </label>
      <label className="block">
        What and why
        <textarea
          rows={3}
          value={create.description ?? ""}
          onChange={(event) =>
            onChange(optional(create, "description", event.target.value))
          }
          className={inputClass}
        />
      </label>
      <label className="block">
        Expected outcome
        <input
          value={create.expectedOutcome ?? ""}
          onChange={(event) =>
            onChange(optional(create, "expectedOutcome", event.target.value))
          }
          className={inputClass}
        />
      </label>
      <label className="block">
        Acceptance criteria{" "}
        <span className="text-zinc-500">(one per line)</span>
        <textarea
          rows={3}
          value={criteria}
          onChange={(event) => {
            setCriteria(event.target.value);
            const lines = event.target.value
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean);
            const next = { ...create };
            if (lines.length) next.acceptanceCriteria = lines;
            else delete next.acceptanceCriteria;
            onChange(next);
          }}
          className={inputClass}
        />
      </label>
      <label className="block">
        Part of <span className="text-zinc-500">(optional)</span>
        <input
          value={create.parentId ?? ""}
          onChange={(event) =>
            onChange(optional(create, "parentId", event.target.value))
          }
          placeholder="{{trigger.workItem.id}}"
          className={`${inputClass} font-mono`}
        />
        <span className={hint}>
          A work item&apos;s ID once filled in, e.g.{" "}
          <code>{"{{steps.<name>.workItemId}}"}</code>. {TEXT_HINT} An
          issue&apos;s title can&apos;t be used here.
        </span>
      </label>
      <label className="flex items-center gap-1">
        <input
          type="checkbox"
          checked={create.needsReview ?? false}
          onChange={(event) =>
            onChange({ ...create, needsReview: event.target.checked })
          }
        />
        A person reviews it
      </label>
    </div>
  );
}

function WorkTransitionFields({
  transition,
  onChange,
}: {
  transition: WorkTransition;
  onChange: (transition: WorkTransition) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          Action
          <select
            value={transition.action}
            onChange={(event) =>
              onChange({
                ...transition,
                action: event.target.value as WorkTransition["action"],
              })
            }
            className={inputClass}
          >
            {WORK_ACTIONS.map((action) => (
              <option key={action} value={action}>
                {action.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Work item{" "}
          <span className="text-zinc-500">(empty: the run&apos;s)</span>
          <input
            value={transition.workItemId ?? ""}
            onChange={(event) =>
              onChange(optional(transition, "workItemId", event.target.value))
            }
            placeholder="{{steps.<name>.workItemId}}"
            className={`${inputClass} font-mono`}
          />
        </label>
      </div>
      <label className="block">
        Why <span className="text-zinc-500">(optional)</span>
        <input
          value={transition.reason ?? ""}
          onChange={(event) =>
            onChange(optional(transition, "reason", event.target.value))
          }
          className={inputClass}
        />
      </label>
    </div>
  );
}

function EndFields({
  step,
  onChange,
}: {
  step: Step<"end">;
  onChange: OnStep<"end">;
}) {
  return (
    <div className="grid gap-3 text-sm sm:grid-cols-3">
      <label className="block">
        The run
        <select
          value={step.outcome}
          onChange={(event) =>
            onChange({
              ...step,
              outcome: event.target.value as "succeeded" | "failed",
            })
          }
          className={inputClass}
        >
          <option value="succeeded">succeeds</option>
          <option value="failed">fails</option>
        </select>
      </label>
      <label className="block sm:col-span-2">
        Message
        <input
          value={step.message ?? ""}
          onChange={(event) =>
            onChange(optional(step, "message", event.target.value))
          }
          className={inputClass}
        />
      </label>
    </div>
  );
}

/**
 * A duration as an amount of minutes, hours or days; a duration one unit
 * can't say (`PT1H30M`) as its text. Optional ones have a checkbox.
 */
function DurationField({
  label,
  value,
  onChange,
  required = false,
}: {
  label: string;
  value: string | null;
  onChange: (duration: string | null) => void;
  required?: boolean;
}) {
  const parts = durationParts(value);
  const [amount, setAmount] = useState(
    String(parts?.amount ?? (required ? 1 : 2)),
  );
  const [unit, setUnit] = useState<DurationUnit>(
    parts?.unit ?? (required ? "H" : "D"),
  );
  const on = required || value !== null;
  const raw = value !== null && parts === null;
  const emit = (nextAmount: string, nextUnit: DurationUnit) =>
    onChange(durationOf(Number(nextAmount), nextUnit) ?? value);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {required ? (
        <span>{label}</span>
      ) : (
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={on}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? durationOf(Number(amount) || 1, unit)
                  : null,
              )
            }
          />
          {label}
        </label>
      )}
      {on && raw ? (
        <input
          aria-label={label}
          value={value ?? ""}
          onChange={(event) => onChange(event.target.value)}
          className={`${small} font-mono`}
        />
      ) : on ? (
        <>
          <input
            aria-label={label}
            type="number"
            min={1}
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              emit(event.target.value, unit);
            }}
            className={`${small} w-24`}
          />
          <select
            aria-label="Unit"
            value={unit}
            onChange={(event) => {
              const next = event.target.value as DurationUnit;
              setUnit(next);
              emit(amount, next);
            }}
            className={small}
          >
            {DURATION_UNITS.map((entry) => (
              <option key={entry.unit} value={entry.unit}>
                {entry.label}
              </option>
            ))}
          </select>
        </>
      ) : (
        <span className={hint}>
          {required
            ? ""
            : "no timeout: it waits until it's decided or the run is cancelled"}
        </span>
      )}
      <span className={hint}>(a minute to 30 days)</span>
    </div>
  );
}
