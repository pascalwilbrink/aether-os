"use client";

import { useActionState, useState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import {
  COUNCIL_LIMITS,
  keyFromName,
  MODES,
  PARTICIPATION,
  SETTINGS,
  type CouncilFields,
  type MemberRow,
} from "@/lib/council-form";
import type { FormState } from "@/lib/forms";

import type { CouncilFormState } from "./actions";

export interface AgentOption {
  id: string;
  name: string;
}

/** A new council: its name, its key (suggested from the name) and what it's for. */
export function NewCouncilForm({
  action,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
}) {
  const [state, run, pending] = useActionState(action, {});
  const [name, setName] = useState(state.values?.text.name ?? "");
  const [key, setKey] = useState(state.values?.text.key ?? "");
  const [keyEdited, setKeyEdited] = useState(Boolean(state.values?.text.key));
  return (
    <form action={run} className="space-y-3">
      <label className="block text-sm">
        Name
        <input
          name="name"
          required
          maxLength={200}
          placeholder="Software Architecture Council"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (!keyEdited) setKey(keyFromName(event.target.value));
          }}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        Key
        <input
          name="key"
          required
          maxLength={63}
          value={key}
          onChange={(event) => {
            setKey(event.target.value);
            setKeyEdited(true);
          }}
          className={`${inputClass} font-mono`}
        />
        <span className="text-xs text-zinc-500">
          Unique in the organization: lowercase letters, digits and hyphens;
          can&apos;t change later.
        </span>
      </label>
      <label className="block text-sm">
        What it&apos;s for
        <textarea
          name="description"
          maxLength={2000}
          rows={3}
          defaultValue={state.values?.text.description}
          className={inputClass}
        />
      </label>
      <FormError error={state.error} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create council"}
      </button>
    </form>
  );
}

const emptyMember = (): MemberRow => ({
  agentId: "",
  participation: "required",
  when: "",
  role: "",
});

/** The council's members: a row each, sent as JSON in `members`. */
function MembersEditor({
  initial,
  agents,
}: {
  initial: string | undefined;
  agents: AgentOption[];
}) {
  const [rows, setRows] = useState<MemberRow[]>(() => {
    try {
      const parsed = JSON.parse(initial || "[]") as MemberRow[];
      return parsed.length > 0 ? parsed : [emptyMember()];
    } catch {
      return [emptyMember()];
    }
  });
  const update = (index: number, change: Partial<MemberRow>) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...change } : row)),
    );
  return (
    <fieldset className="text-sm">
      <legend className="font-medium">Members</legend>
      <input type="hidden" name="members" value={JSON.stringify(rows)} />
      <p className="text-xs text-zinc-500">
        Required members always take part, conditional ones when what you
        describe applies, optional ones only when the facilitator invites them.
      </p>
      <ul className="mt-2 space-y-2">
        {rows.map((row, index) => (
          <li
            key={index}
            className="grid gap-2 rounded-xl border border-zinc-200 p-3 sm:grid-cols-[1fr_16rem] dark:border-zinc-800"
          >
            <select
              aria-label={`Member ${index + 1}`}
              value={row.agentId}
              onChange={(event) =>
                update(index, { agentId: event.target.value })
              }
              className={`${inputClass} mt-0`}
            >
              <option value="">Choose an agent…</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
            <select
              aria-label={`How member ${index + 1} takes part`}
              value={row.participation}
              onChange={(event) =>
                update(index, {
                  participation: event.target
                    .value as MemberRow["participation"],
                })
              }
              className={`${inputClass} mt-0`}
            >
              {PARTICIPATION.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}: {entry.hint}
                </option>
              ))}
            </select>
            {row.participation === "conditional" ? (
              <input
                aria-label={`When member ${index + 1} takes part`}
                placeholder="When it takes part, e.g. authentication or data handling"
                value={row.when}
                onChange={(event) =>
                  update(index, { when: event.target.value })
                }
                className={`${inputClass} mt-0 sm:col-span-2`}
              />
            ) : null}
            <input
              aria-label={`Member ${index + 1}'s role here`}
              placeholder="Its role in this council (optional), e.g. challenges assumptions"
              value={row.role}
              onChange={(event) => update(index, { role: event.target.value })}
              className={`${inputClass} mt-0 sm:col-span-2`}
            />
            <button
              type="button"
              onClick={() =>
                setRows((current) => current.filter((_, i) => i !== index))
              }
              className="justify-self-start text-sm text-zinc-500 underline hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      {rows.length < COUNCIL_LIMITS.members ? (
        <button
          type="button"
          onClick={() => setRows((current) => [...current, emptyMember()])}
          className="mt-2 text-sm font-medium text-violet-600 hover:text-violet-500 dark:text-violet-400"
        >
          + Add a member
        </button>
      ) : null}
    </fieldset>
  );
}

/**
 * The next version of a council: facilitator, members, ways of working and
 * deliberation limits, prefilled from the latest version; saved as a draft
 * or published at once.
 */
export function CouncilVersionForm({
  action,
  agents,
  defaults,
  next,
}: {
  action: (
    state: CouncilFormState,
    form: FormData,
  ) => Promise<CouncilFormState>;
  agents: AgentOption[];
  defaults: CouncilFields;
  /** The new version's number. */
  next: number;
}) {
  const [state, run, pending] = useActionState(action, {});
  const values: CouncilFields = state.values?.text ?? defaults;
  const text = (name: string) => values[name] ?? "";
  return (
    <form action={run} className="space-y-5 px-6 pb-6">
      <label className="block text-sm">
        <span className="font-medium">Facilitator</span>{" "}
        <span className="text-zinc-500">
          (leads, decides who takes part, concludes)
        </span>
        <select
          key={`facilitator-${text("facilitator")}`}
          name="facilitator"
          defaultValue={text("facilitator")}
          className={inputClass}
        >
          <option value="">Choose an agent…</option>
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
      </label>
      <MembersEditor
        key={`members-${text("members")}`}
        initial={text("members")}
        agents={agents}
      />
      <fieldset className="space-y-1.5 text-sm">
        <legend className="font-medium">Ways of working</legend>
        {SETTINGS.map(([name, label]) => (
          <label
            key={`${name}-${text(name)}`}
            className="flex items-center gap-2"
          >
            <input
              type="checkbox"
              name={name}
              defaultChecked={text(name) === "on"}
            />
            {label}
          </label>
        ))}
        <label className="block pt-2">
          Default mode
          <select
            key={`mode-${text("defaultMode")}`}
            name="defaultMode"
            defaultValue={text("defaultMode") || "facilitated"}
            className={inputClass}
          >
            {MODES.map((mode) => (
              <option key={mode.value} value={mode.value}>
                {mode.label}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <fieldset className="space-y-1.5 text-sm">
        <legend className="font-medium">Deliberation</legend>
        <label className="block">
          Rounds at most
          <input
            key={`rounds-${text("maxRounds")}`}
            name="maxRounds"
            type="number"
            min={1}
            max={COUNCIL_LIMITS.maxRounds}
            defaultValue={text("maxRounds") || "3"}
            className={`${inputClass} w-24`}
          />
        </label>
        <label
          key={`responses-${text("allowAgentResponses")}`}
          className="flex items-center gap-2"
        >
          <input
            type="checkbox"
            name="allowAgentResponses"
            defaultChecked={text("allowAgentResponses") === "on"}
          />
          Members see earlier answers in a round and can respond to them
        </label>
        <label
          key={`conclusion-${text("requireFacilitatorConclusion")}`}
          className="flex items-center gap-2"
        >
          <input
            type="checkbox"
            name="requireFacilitatorConclusion"
            defaultChecked={text("requireFacilitatorConclusion") === "on"}
          />
          A round ends with the facilitator&apos;s conclusion
        </label>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="publish"
          defaultChecked={text("publish") === "on"}
        />
        Publish it: new sessions use it
      </label>
      <FormError error={state.error} />
      {state.notice ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-400"
        >
          {state.notice}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : `Save version ${next}`}
      </button>
    </form>
  );
}
