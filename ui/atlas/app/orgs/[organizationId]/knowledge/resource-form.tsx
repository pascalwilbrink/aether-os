"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { buttonClass, FormStatus, inputClass } from "@aether-os/harmonia";

import type { FormState } from "@/lib/forms";
import { KNOWLEDGE_TYPES } from "@/lib/knowledge";

import { ContentField } from "./content-field";

type Option = { id: string; name: string };

interface Props {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  persons: (Option & { signedUp: boolean })[];
  /** The person the signed-in user is, to answer for it unless changed. */
  me: string | null;
  departments: Option[];
  projects: Option[];
}

/**
 * A new resource, with the first draft of what it says. Next keeps the form
 * when the page is left (so coming back finds what was typed): once it was
 * sent, the next visit starts an empty one.
 */
export function ResourceForm(props: Props) {
  const [round, setRound] = useState(0);
  const sent = useRef(false);
  useEffect(
    () => () => {
      if (!sent.current) return;
      sent.current = false;
      setRound((n) => n + 1);
    },
    [],
  );
  return (
    <Fields
      key={round}
      {...props}
      onSend={() => {
        sent.current = true;
      }}
    />
  );
}

function Fields({
  action,
  persons,
  me,
  departments,
  projects,
  onSend,
}: Props & { onSend: () => void }) {
  const [state, run, pending] = useActionState(action, {});
  const value = (name: string, fallback = "") =>
    state.values?.text[name] ?? fallback;
  // A select keeps what was chosen when the form comes back refused.
  const key = (name: string) => `${name}-${value(name)}`;

  return (
    <form action={run} onSubmit={onSend} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block text-sm">
          Title
          <input
            name="title"
            required
            maxLength={200}
            defaultValue={value("title")}
            placeholder="Code review policy"
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Kind
          <select
            key={key("knowledgeType")}
            name="knowledgeType"
            required
            defaultValue={value("knowledgeType", "policy")}
            className={inputClass}
          >
            {KNOWLEDGE_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block text-sm">
        What it&apos;s about <span className="text-zinc-500">(optional)</span>
        <input
          name="description"
          maxLength={2000}
          defaultValue={value("description")}
          className={inputClass}
        />
      </label>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block text-sm">
          Belongs to
          <select
            key={key("ownedBy")}
            name="ownedBy"
            defaultValue={value("ownedBy")}
            className={inputClass}
          >
            <option value="">The whole organization</option>
            {departments.length > 0 ? (
              <optgroup label="Departments">
                {departments.map((d) => (
                  <option key={d.id} value={`department:${d.id}`}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {projects.length > 0 ? (
              <optgroup label="Projects">
                {projects.map((p) => (
                  <option key={p.id} value={`project:${p.id}`}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <span className="text-xs text-zinc-500">
            Can&apos;t change later. The organization&apos;s is seen by every
            project.
          </span>
        </label>
        <label className="block text-sm">
          Tags <span className="text-zinc-500">(optional)</span>
          <input
            name="tags"
            defaultValue={value("tags")}
            placeholder="quality, laravel"
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Who answers for it
          <select
            key={key("ownerId")}
            name="ownerId"
            required
            defaultValue={value("ownerId", me ?? persons[0]?.id)}
            className={inputClass}
          >
            {persons.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Who approves changes
          <select
            key={key("approverId")}
            name="approverId"
            defaultValue={value("approverId")}
            className={inputClass}
          >
            <option value="">Any owner or admin</option>
            {persons
              .filter((person) => person.signedUp)
              .map((person) => (
                <option key={person.id} value={person.id}>
                  Only {person.name}
                </option>
              ))}
          </select>
          <span className="text-xs text-zinc-500">
            People who haven&apos;t signed up can&apos;t approve yet.
          </span>
        </label>
      </div>
      <ContentField />
      <FormStatus state={state} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save as a draft"}
      </button>
    </form>
  );
}
