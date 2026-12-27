"use client";

import Link from "next/link";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  ArrowRightIcon,
  CheckCircleIcon,
  CloseIcon,
  PlusIcon,
  PuzzleIcon,
} from "@aether-os/design";

import {
  AGENT_STEPS,
  defaultInstructions,
  emptyDraft,
  stepError,
  VOCABULARY_LABELS,
  type AgentDraft,
  type AgentStep,
  type Vocabulary,
} from "@/lib/agent-draft";

import type { CreateAgentState } from "./actions";

export interface FactoryOptions {
  /** Pylon's available chat models; null when Pylon doesn't answer. */
  models: { value: string; label: string; provider: string }[] | null;
  /** Hephaestus's tool servers; null when it doesn't answer. */
  toolServers: { name: string; description: string }[] | null;
  /** Agora's active skills at their latest version; null when it doesn't answer. */
  skills: { name: string; description: string; version: string }[] | null;
}

const FIELD =
  "mt-2 w-full rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm outline-none placeholder:text-zinc-400 focus:border-violet-400 dark:border-zinc-800 dark:bg-[#0f0f12] dark:focus:border-violet-500/60";
const LABEL = "block text-sm font-medium text-zinc-700 dark:text-zinc-300";

/**
 * One object, not a `{}` per render: on the server each re-render takes the
 * initial state anew, and a new object would look like a new outcome forever.
 */
const INITIAL_STATE: CreateAgentState = {};

/**
 * "Create agent" and its wizard: identity, configuration, capabilities,
 * availability and a review, kept in the browser until it's sent; the
 * Server Function makes the agent and its first version in Agora.
 */
export function AgentFactory({
  action,
  options,
  base,
  openOnLoad = false,
  version,
  trigger,
}: {
  action: (
    state: CreateAgentState,
    form: FormData,
  ) => Promise<CreateAgentState>;
  options: FactoryOptions;
  /** `/orgs/<id>/agents`, for the agent made when something after it was refused. */
  base: string;
  /** Open at once (`?create=1`, from the dashboard). */
  openOnLoad?: boolean;
  /**
   * Writing a new version of an existing agent instead: its number and the
   * draft it starts from (the current version); there's no identity step.
   */
  version?: { number: number; initial: AgentDraft };
  /** What opens it, in place of the "Create agent" button. */
  trigger?: (open: () => void) => ReactNode;
}) {
  // Editing shows the same steps, prefilled, and opens on the configuration.
  const steps = AGENT_STEPS;
  const first = version ? 1 : 0;
  const start = () => (version ? version.initial : emptyDraft());
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<AgentDraft>(start);
  const [step, setStep] = useState(first);
  const [problem, setProblem] = useState<string | null>(null);
  const [state, submit, pending] = useActionState(action, INITIAL_STATE);
  const [shownState, setShownState] = useState<CreateAgentState>(INITIAL_STATE);

  // Opening is state (a trigger renders with `open`); the dialog follows it.
  const [isOpen, setIsOpen] = useState(openOnLoad);
  useEffect(() => {
    if (isOpen && !dialog.current?.open) dialog.current?.showModal();
  }, [isOpen]);

  // A refused submit goes back to the step with the problem.
  if (state !== shownState) {
    setShownState(state);
    if (state.step)
      setStep(
        Math.max(
          0,
          steps.findIndex((s) => s.key === state.step),
        ),
      );
  }

  const key: AgentStep = steps[step].key;
  const update = (patch: Partial<AgentDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setProblem(null);
  };
  const goTo = (next: number) => {
    // Configuration starts from instructions written out of the identity.
    if (steps[next].key === "configuration" && !draft.instructions.trim()) {
      update({ instructions: defaultInstructions(draft) });
    }
    setStep(next);
    setProblem(null);
  };
  const forward = () => {
    const error = stepError(draft, key);
    if (error) setProblem(error);
    else goTo(step + 1);
  };
  const close = () => dialog.current?.close();
  const reset = () => {
    setDraft(start());
    setStep(first);
    setProblem(null);
  };

  const open = () => setIsOpen(true);

  return (
    <>
      {trigger ? (
        trigger(open)
      ) : (
        <button
          type="button"
          onClick={open}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-medium text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500"
        >
          <PlusIcon width={18} height={18} />
          Create agent
        </button>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="agent-factory-title"
        onClose={() => {
          setIsOpen(false);
          reset();
        }}
        className="m-auto w-full max-w-4xl rounded-3xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm dark:border-zinc-800 dark:bg-[#141418] dark:text-zinc-100"
      >
        <form
          action={submit}
          className="flex max-h-[90vh] flex-col"
          onKeyDown={(event) => {
            // Enter in a one-line field goes on a step; only the review's button sends.
            const target = event.target as HTMLElement;
            if (
              event.key === "Enter" &&
              target.tagName === "INPUT" &&
              key !== "review"
            ) {
              event.preventDefault();
              if (target.getAttribute("data-enter") !== "local") forward();
            }
          }}
        >
          <input type="hidden" name="draft" value={JSON.stringify(draft)} />

          <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-8 py-6 dark:border-zinc-800">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.2em] text-violet-600 uppercase dark:text-violet-400">
                <PuzzleIcon width={16} height={16} />
                Agent factory
              </p>
              <h2 id="agent-factory-title" className="mt-2 text-2xl font-bold">
                {version ? `Edit ${draft.name}` : "Create an agent"}
              </h2>
              <p className="mt-1 text-sm text-zinc-500">
                {version
                  ? `Prefilled from its current version. A changed name or description is saved as is; a changed configuration becomes version ${version.number}.`
                  : "Define an organizational participant: the agent and its first version, in Agora."}
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <CloseIcon width={20} height={20} />
            </button>
          </div>

          <ol className="flex items-center gap-3 overflow-x-auto border-b border-zinc-200 px-8 py-5 dark:border-zinc-800">
            {steps.map((entry, index) => (
              <li key={entry.key} className="flex shrink-0 items-center gap-3">
                <button
                  type="button"
                  disabled={index > step}
                  onClick={() => goTo(index)}
                  aria-current={index === step ? "step" : undefined}
                  className="flex items-center gap-2.5 disabled:cursor-default"
                >
                  <span
                    className={`flex size-8 items-center justify-center rounded-full border text-sm ${
                      index === step
                        ? "border-violet-600 bg-violet-600 text-white"
                        : index < step
                          ? "border-violet-300 text-violet-600 dark:border-violet-500/50 dark:text-violet-300"
                          : "border-zinc-300 text-zinc-500 dark:border-zinc-700"
                    }`}
                  >
                    {index < step ? (
                      <CheckCircleIcon width={16} height={16} />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span
                    className={`text-sm ${index === step ? "font-medium" : "text-zinc-500"}`}
                  >
                    {entry.label}
                  </span>
                </button>
                {index < steps.length - 1 ? (
                  <span className="h-px w-10 bg-zinc-200 dark:bg-zinc-800" />
                ) : null}
              </li>
            ))}
          </ol>

          <div className="min-h-0 flex-1 overflow-y-auto px-8 py-8">
            <div className="mx-auto max-w-2xl">
              {key === "identity" ? (
                <Identity
                  draft={draft}
                  update={update}
                  editing={Boolean(version)}
                />
              ) : key === "configuration" ? (
                <Configuration
                  draft={draft}
                  update={update}
                  models={options.models}
                />
              ) : key === "capabilities" ? (
                <Capabilities draft={draft} update={update} options={options} />
              ) : key === "availability" ? (
                <Availability
                  draft={draft}
                  update={update}
                  number={version?.number ?? 1}
                />
              ) : (
                <Review
                  draft={draft}
                  options={options}
                  number={version?.number ?? 1}
                  goTo={(stepKey) =>
                    goTo(steps.findIndex((s) => s.key === stepKey))
                  }
                  withIdentity
                />
              )}

              {problem || state.error ? (
                <p
                  role="alert"
                  className="mt-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                >
                  {problem ?? state.error}
                  {!problem && state.agentId ? (
                    <>
                      {" "}
                      <Link
                        href={`${base}/${state.agentId}`}
                        className="font-medium underline"
                      >
                        Open the agent
                      </Link>
                    </>
                  ) : null}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-zinc-200 px-8 py-5 dark:border-zinc-800">
            <button
              type="button"
              onClick={step === 0 ? close : () => goTo(step - 1)}
              className="rounded-xl border border-zinc-300 px-5 py-2.5 font-medium hover:border-zinc-400 dark:border-zinc-700 dark:hover:border-zinc-500"
            >
              {step === 0 ? "Cancel" : "Back"}
            </button>
            {key === "review" ? (
              <button
                type="submit"
                disabled={pending}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 font-medium text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500 disabled:opacity-60"
              >
                {pending
                  ? "Saving…"
                  : version
                    ? "Save changes"
                    : draft.publish
                      ? "Create and publish"
                      : "Create as draft"}
              </button>
            ) : (
              <button
                type="button"
                onClick={forward}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 font-medium text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500"
              >
                Continue
                <ArrowRightIcon width={16} height={16} />
              </button>
            )}
          </div>
        </form>
      </dialog>
    </>
  );
}

type StepProps = {
  draft: AgentDraft;
  update: (patch: Partial<AgentDraft>) => void;
};

function Heading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="mb-6">
      <h3 className="text-lg font-medium">{title}</h3>
      <p className="mt-1 text-sm text-zinc-500">{description}</p>
    </div>
  );
}

function Identity({
  draft,
  update,
  editing,
}: StepProps & { editing: boolean }) {
  return (
    <div className="space-y-6">
      <Heading
        title={editing ? "Identity" : "Start with identity"}
        description={
          editing
            ? "Its name and description. Changing them doesn't make a new version."
            : "Give your agent a clear name and a reason to exist."
        }
      />
      <label className={LABEL}>
        Agent name <span className="text-rose-500">*</span>
        <input
          autoFocus
          value={draft.name}
          onChange={(event) => update({ name: event.target.value })}
          maxLength={200}
          placeholder="e.g. Engineering Assistant"
          className={FIELD}
        />
      </label>
      <label className={LABEL}>
        Description
        <textarea
          value={draft.description}
          onChange={(event) => update({ description: event.target.value })}
          rows={3}
          maxLength={2000}
          placeholder="What does this agent help your organization do?"
          className={FIELD}
        />
      </label>
      {editing ? null : (
        <label className={LABEL}>
          Purpose
          <textarea
            value={draft.purpose}
            onChange={(event) => update({ purpose: event.target.value })}
            rows={3}
            placeholder="What outcomes is it responsible for?"
            className={FIELD}
          />
          <span className="mt-1.5 block text-xs font-normal text-zinc-500">
            Starts its instructions, on the next step.
          </span>
        </label>
      )}
    </div>
  );
}

function Configuration({
  draft,
  update,
  models,
}: StepProps & { models: FactoryOptions["models"] }) {
  const providers = [...new Set((models ?? []).map((m) => m.provider))];
  return (
    <div className="space-y-6">
      <Heading
        title="Configure how it thinks and runs"
        description="Its model (through Pylon), its instructions and its runtime in Hephaestus."
      />
      <label className={LABEL}>
        Model <span className="text-rose-500">*</span>
        {models === null ? (
          <span className="mt-2 block text-sm font-normal text-rose-600 dark:text-rose-400">
            Pylon can&apos;t be reached, so there are no models to choose from.
            Try again later.
          </span>
        ) : (
          <select
            value={draft.model}
            onChange={(event) => update({ model: event.target.value })}
            className={FIELD}
          >
            <option value="">Choose a model</option>
            {providers.map((provider) => (
              <optgroup key={provider} label={provider}>
                {models
                  .filter((m) => m.provider === provider)
                  .map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        )}
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={LABEL}>
          Temperature
          <input
            value={draft.temperature}
            onChange={(event) => update({ temperature: event.target.value })}
            inputMode="decimal"
            placeholder="The model's default"
            className={FIELD}
          />
        </label>
        <label className={LABEL}>
          Max tokens
          <input
            value={draft.maxTokens}
            onChange={(event) => update({ maxTokens: event.target.value })}
            inputMode="numeric"
            placeholder="The model's default"
            className={FIELD}
          />
        </label>
      </div>
      <label className={LABEL}>
        Instructions <span className="text-rose-500">*</span>
        <textarea
          value={draft.instructions}
          onChange={(event) => update({ instructions: event.target.value })}
          rows={8}
          className={`${FIELD} font-mono text-xs leading-relaxed`}
        />
      </label>
      <fieldset className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
        <legend className="px-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Runtime
        </legend>
        <div className="flex flex-wrap gap-2">
          {(["standard", "coding"] as const).map((mode) => (
            <Choice
              key={mode}
              checked={draft.executionMode === mode}
              onSelect={() => update({ executionMode: mode })}
              title={mode === "standard" ? "Standard" : "Coding"}
              detail={
                mode === "standard"
                  ? "Answers and acts with its tools"
                  : "Works in a repository"
              }
            />
          ))}
        </div>
        <label className={LABEL}>
          Steps per task
          <input
            value={draft.maxSteps}
            onChange={(event) => update({ maxSteps: event.target.value })}
            inputMode="numeric"
            placeholder="20; more for coding (at most 200)"
            className={FIELD}
          />
        </label>
        <label className={LABEL}>
          The organization&apos;s vocabulary
          <select
            value={draft.vocabulary}
            onChange={(event) =>
              update({ vocabulary: event.target.value as Vocabulary })
            }
            className={FIELD}
          >
            {(Object.keys(VOCABULARY_LABELS) as Vocabulary[]).map((mode) => (
              <option key={mode} value={mode}>
                {VOCABULARY_LABELS[mode].title}:{" "}
                {VOCABULARY_LABELS[mode].detail}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={draft.sandboxRequired}
            onChange={(event) =>
              update({
                sandboxRequired: event.target.checked,
                networkAccess: event.target.checked
                  ? draft.networkAccess
                  : "none",
              })
            }
            className="size-4 accent-violet-600"
          />
          Runs in a sandbox (a hardened container per run)
        </label>
        {draft.sandboxRequired ? (
          <div className="space-y-3 pl-7">
            <label className={LABEL}>
              Image
              <input
                value={draft.sandboxImage}
                onChange={(event) =>
                  update({ sandboxImage: event.target.value })
                }
                maxLength={255}
                spellCheck={false}
                placeholder="The platform's default"
                className={`${FIELD} font-mono text-xs`}
              />
              <span className="mt-1 block text-xs font-normal text-zinc-500">
                What&apos;s installed in it, e.g. PHP. One of the images
                Hephaestus allows; a wrong one is refused with the list.
              </span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={LABEL}>
                Memory (MiB)
                <input
                  value={draft.sandboxMemoryMb}
                  onChange={(event) =>
                    update({ sandboxMemoryMb: event.target.value })
                  }
                  inputMode="numeric"
                  placeholder="The platform's default"
                  className={FIELD}
                />
              </label>
              <label className={LABEL}>
                Workspace (MiB)
                <input
                  value={draft.sandboxWorkspaceMb}
                  onChange={(event) =>
                    update({ sandboxWorkspaceMb: event.target.value })
                  }
                  inputMode="numeric"
                  placeholder="The platform's default"
                  className={FIELD}
                />
              </label>
            </div>
            <p className="text-xs text-zinc-500">
              Files in the workspace count against the memory.
            </p>
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={draft.networkAccess === "restricted"}
                onChange={(event) =>
                  update({
                    networkAccess: event.target.checked ? "restricted" : "none",
                  })
                }
                className="size-4 accent-violet-600"
              />
              Restricted network: package registries and the hosts below
            </label>
            {draft.networkAccess === "restricted" ? (
              <textarea
                aria-label="Allowed hosts"
                value={draft.allowedHosts}
                onChange={(event) =>
                  update({ allowedHosts: event.target.value })
                }
                rows={2}
                placeholder="api.example.com, *.example.com"
                className={`${FIELD} mt-0 font-mono text-xs`}
              />
            ) : null}
          </div>
        ) : null}
      </fieldset>
    </div>
  );
}

function Capabilities({
  draft,
  update,
  options,
}: StepProps & { options: FactoryOptions }) {
  const [entry, setEntry] = useState("");
  const add = () => {
    const values = entry
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    if (values.length > 0)
      update({
        capabilities: [...new Set([...draft.capabilities, ...values])],
      });
    setEntry("");
  };
  const toggle = <T,>(list: T[], item: T, same: (a: T, b: T) => boolean) =>
    list.some((x) => same(x, item))
      ? list.filter((x) => !same(x, item))
      : [...list, item];

  return (
    <div className="space-y-8">
      <Heading
        title="What it can do"
        description="Capabilities it declares, tools from the organization's tool servers, and skills it follows."
      />
      <div>
        <p className={LABEL}>Capabilities</p>
        <div className="mt-2 flex gap-2">
          <input
            value={entry}
            onChange={(event) => setEntry(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                add();
              }
            }}
            data-enter="local"
            placeholder="e.g. code-review, incident-response"
            className={`${FIELD} mt-0`}
          />
          <button
            type="button"
            onClick={add}
            className="shrink-0 rounded-xl border border-zinc-300 px-4 text-sm font-medium hover:border-zinc-400 dark:border-zinc-700 dark:hover:border-zinc-500"
          >
            Add
          </button>
        </div>
        {draft.capabilities.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {draft.capabilities.map((capability) => (
              <span
                key={capability}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 py-1 pr-1.5 pl-3 text-sm dark:border-zinc-700"
              >
                {capability}
                <button
                  type="button"
                  aria-label={`Remove ${capability}`}
                  onClick={() =>
                    update({
                      capabilities: draft.capabilities.filter(
                        (c) => c !== capability,
                      ),
                    })
                  }
                  className="rounded p-0.5 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  <CloseIcon width={14} height={14} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <OptionList
        title="Tool servers"
        hint="All of a server's tools; choose single tools on the agent in Iris."
        unavailable={
          options.toolServers === null
            ? "Hephaestus can't be reached, so tool servers can't be chosen now."
            : null
        }
        empty="The organization has no tool servers yet."
        items={(options.toolServers ?? []).map((server) => ({
          key: server.name,
          title: server.name,
          detail: server.description,
          checked: draft.toolServers.includes(server.name),
          onToggle: () =>
            update({
              toolServers: toggle(
                draft.toolServers,
                server.name,
                (a, b) => a === b,
              ),
            }),
        }))}
      />

      <OptionList
        title="Skills"
        hint="Pinned at their latest version."
        unavailable={
          options.skills === null ? "Agora's skills can't be read now." : null
        }
        empty="The organization has no skills yet."
        items={(options.skills ?? []).map((skill) => ({
          key: skill.name,
          title: `${skill.name} · v${skill.version}`,
          detail: skill.description,
          checked: draft.skills.some((s) => s.name === skill.name),
          onToggle: () =>
            update({
              skills: toggle(
                draft.skills,
                { name: skill.name, version: skill.version },
                (a, b) => a.name === b.name,
              ),
            }),
        }))}
      />
    </div>
  );
}

function OptionList({
  title,
  hint,
  unavailable,
  empty,
  items,
}: {
  title: string;
  hint: string;
  unavailable: string | null;
  empty: string;
  items: {
    key: string;
    title: string;
    detail: string;
    checked: boolean;
    onToggle: () => void;
  }[];
}) {
  return (
    <div>
      <p className={LABEL}>{title}</p>
      <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>
      {unavailable ? (
        <p className="mt-3 text-sm text-zinc-500">{unavailable}</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">{empty}</p>
      ) : (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {items.map((item) => (
            <li key={item.key}>
              <label
                className={`flex h-full cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 ${
                  item.checked
                    ? "border-violet-400 bg-violet-50 dark:border-violet-500/50 dark:bg-violet-500/10"
                    : "border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700"
                }`}
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={item.onToggle}
                  className="mt-0.5 size-4 accent-violet-600"
                />
                <span className="min-w-0">
                  <span className="block font-mono text-sm">{item.title}</span>
                  {item.detail ? (
                    <span className="mt-0.5 line-clamp-2 block text-xs text-zinc-500">
                      {item.detail}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Choice({
  checked,
  onSelect,
  title,
  detail,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`flex-1 rounded-xl border px-4 py-3 text-left ${
        checked
          ? "border-violet-400 bg-violet-50 dark:border-violet-500/50 dark:bg-violet-500/10"
          : "border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700"
      }`}
    >
      <span className="block text-sm font-medium">{title}</span>
      <span className="mt-0.5 block text-xs text-zinc-500">{detail}</span>
    </button>
  );
}

function Availability({
  draft,
  update,
  number,
}: StepProps & { number: number }) {
  return (
    <div className="space-y-6">
      <Heading
        title="Make it available"
        description="An agent belongs to the whole organization. Publishing its version lets tasks, sessions, councils and automations use it."
      />
      <div role="radiogroup" aria-label="Availability" className="grid gap-3">
        <Choice
          checked={draft.publish}
          onSelect={() => update({ publish: true })}
          title="Publish now"
          detail={
            number === 1
              ? "Version 1 is published at once: the agent can run."
              : `Version ${number} is published at once; the one published now is deprecated.`
          }
        />
        <Choice
          checked={!draft.publish}
          onSelect={() => update({ publish: false })}
          title="Keep as a draft"
          detail={
            number === 1
              ? "Version 1 waits as a draft; publish it later from its Versions tab. It can't run until then."
              : `Version ${number} waits as a draft; the published one keeps running until you publish it.`
          }
        />
      </div>
    </div>
  );
}

function Review({
  draft,
  options,
  number,
  goTo,
  withIdentity,
}: {
  draft: AgentDraft;
  options: FactoryOptions;
  number: number;
  goTo: (step: AgentStep) => void;
  withIdentity: boolean;
}) {
  const model =
    options.models?.find((m) => m.value === draft.model)?.label ?? draft.model;
  const section = (
    step: AgentStep,
    title: string,
    rows: [string, ReactNode][],
  ) => (
    <section className="rounded-xl border border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
        <h4 className="text-sm font-medium">{title}</h4>
        <button
          type="button"
          onClick={() => goTo(step)}
          className="text-sm text-violet-600 hover:text-violet-500 dark:text-violet-400"
        >
          Edit
        </button>
      </div>
      <dl className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-4 px-4 py-2.5">
            <dt className="w-32 shrink-0 text-zinc-500">{label}</dt>
            <dd className="min-w-0 flex-1 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
  const none = <span className="text-zinc-400">None</span>;
  return (
    <div className="space-y-4">
      <Heading
        title="Review"
        description={
          withIdentity
            ? "Check it over; this creates the agent and its version 1 in Agora."
            : `Check it over. A changed name or description is saved; a changed configuration becomes version ${number}.`
        }
      />
      {withIdentity
        ? section("identity", "Identity", [
            ["Name", draft.name],
            ["Description", draft.description || none],
          ])
        : null}
      {section("configuration", "Configuration", [
        ["Model", model],
        [
          "Settings",
          [
            draft.temperature ? `temperature ${draft.temperature}` : null,
            draft.maxTokens ? `max ${draft.maxTokens} tokens` : null,
          ]
            .filter(Boolean)
            .join(", ") || "The model's defaults",
        ],
        [
          "Runtime",
          `${draft.executionMode === "coding" ? "Coding" : "Standard"}${
            draft.sandboxRequired
              ? `, in a sandbox${draft.networkAccess === "restricted" ? " with restricted network" : " without network"}`
              : ""
          }`,
        ],
        ...(draft.sandboxRequired
          ? ([
              [
                "Sandbox",
                [
                  draft.sandboxImage.trim() || "the default image",
                  draft.sandboxMemoryMb.trim()
                    ? `${draft.sandboxMemoryMb} MiB memory`
                    : null,
                  draft.sandboxWorkspaceMb.trim()
                    ? `${draft.sandboxWorkspaceMb} MiB workspace`
                    : null,
                ]
                  .filter(Boolean)
                  .join(", "),
              ],
            ] as [string, ReactNode][])
          : []),
        ["Steps per task", draft.maxSteps.trim() || "20 (the default)"],
        ["Vocabulary", VOCABULARY_LABELS[draft.vocabulary].title],
        [
          "Instructions",
          <span
            key="i"
            className="line-clamp-3 font-mono text-xs whitespace-pre-wrap"
          >
            {draft.instructions}
          </span>,
        ],
      ])}
      {section("capabilities", "Capabilities", [
        ["Capabilities", draft.capabilities.join(", ") || none],
        ["Tool servers", draft.toolServers.join(", ") || none],
        [
          "Skills",
          draft.skills.map((s) => `${s.name} v${s.version}`).join(", ") || none,
        ],
      ])}
      {section("availability", "Availability", [
        [
          `Version ${number}`,
          draft.publish ? "Published at once" : "Kept as a draft",
        ],
      ])}
    </div>
  );
}
