"use client";

import { useActionState, useState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

import {
  KNOWLEDGE_TYPES,
  STEWARD_ROLES,
  type Steward,
  type StewardRole,
} from "@/lib/episteme";

import {
  type FormState,
  type ResourceRef,
  type VersionRef,
  archiveResourceAction,
  createResourceAction,
  decideVersionAction,
  publishVersionAction,
  saveDraftAction,
  setScopesAction,
  setStewardsAction,
  submitVersionAction,
  updateResourceAction,
  withdrawVersionAction,
} from "./actions";

type Choice = { id: string; name: string };

function Notice({ state }: { state: FormState }) {
  return (
    <>
      <FormError error={state.error} />
      {state.notice ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-300"
        >
          {state.notice}
        </p>
      ) : null}
    </>
  );
}

/** Stewards as rows of a person and a role; sent as JSON in `stewards`. */
export function StewardsEditor({
  persons,
  initial,
}: {
  persons: { id: string; name: string; email: string }[];
  initial: Steward[];
}) {
  const [rows, setRows] = useState<{ personId: string; role: StewardRole }[]>(
    initial.length ? initial : [{ personId: "", role: "owner" }],
  );
  const change = (index: number, patch: Partial<Steward>) =>
    setRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <fieldset className="space-y-2 text-sm">
      <legend>
        Stewards{" "}
        <span className="text-zinc-500">
          (people of the organization; at least one owner. Approvers approve
          versions; without any, the organization&apos;s owners and admins do)
        </span>
      </legend>
      <input type="hidden" name="stewards" value={JSON.stringify(rows)} />
      {rows.map((row, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <select
            aria-label={`Steward ${index + 1}`}
            value={row.personId}
            onChange={(event) =>
              change(index, { personId: event.target.value })
            }
            className={`${inputClass} max-w-xs`}
          >
            <option value="">Choose a person</option>
            {persons.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name} ({person.email})
              </option>
            ))}
          </select>
          <select
            aria-label={`Steward ${index + 1}'s role`}
            value={row.role}
            onChange={(event) =>
              change(index, { role: event.target.value as StewardRole })
            }
            className={`${inputClass} max-w-xs`}
          >
            {STEWARD_ROLES.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}: {role.hint}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setRows(rows.filter((_, at) => at !== index))}
            disabled={rows.length === 1}
            className={secondaryButtonClass}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setRows([...rows, { personId: "", role: "maintainer" }])}
        className={secondaryButtonClass}
      >
        Add a steward
      </button>
      {persons.length === 0 ? (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          The organization&apos;s people can&apos;t be listed right now (Polis),
          so no steward can be chosen.
        </p>
      ) : null}
    </fieldset>
  );
}

/** Where it applies: departments, teams and projects (`scope:<type>:<id>`); none is everywhere its owner is. */
export function ScopeFields({
  departments,
  teams,
  projects,
  checked,
}: {
  departments: Choice[];
  teams: Choice[];
  projects: Choice[];
  checked: Record<string, string | undefined>;
}) {
  const groups: [string, "department" | "team" | "project", Choice[]][] = [
    ["Departments", "department", departments],
    ["Teams", "team", teams],
    ["Projects", "project", projects],
  ];
  return (
    <fieldset className="space-y-2 text-sm">
      <legend>
        Applies to{" "}
        <span className="text-zinc-500">
          (none: wherever its owner is, the whole organization for the
          organization&apos;s)
        </span>
      </legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {groups.map(([label, type, choices]) => (
          <div key={type}>
            <p className="text-xs text-zinc-500">{label}</p>
            {choices.length === 0 ? (
              <p className="text-xs text-zinc-500">None</p>
            ) : (
              choices.map((choice) => (
                <label key={choice.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name={`scope:${type}:${choice.id}`}
                    defaultChecked={
                      checked[`scope:${type}:${choice.id}`] === "on"
                    }
                  />
                  {choice.name}
                </label>
              ))
            )}
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/** A new resource: kind, title, owner, tags, where it applies, stewards and its first draft. */
export function NewResourceForm({
  organizationId,
  persons,
  departments,
  teams,
  projects,
  start: initial,
  initialStewards,
}: {
  organizationId: string;
  persons: { id: string; name: string; email: string }[];
  departments: Choice[];
  teams: Choice[];
  projects: Choice[];
  start: Record<string, string>;
  initialStewards: Steward[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createResourceAction.bind(null, organizationId),
    {},
  );
  const start = state.values ?? initial;
  let stewards = initialStewards;
  try {
    if (state.values?.stewards) stewards = JSON.parse(state.values.stewards);
  } catch {}
  return (
    <form action={action} className="space-y-4">
      <Notice state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Kind
          <select
            key={`type:${start.knowledgeType}`}
            name="knowledgeType"
            required
            defaultValue={start.knowledgeType ?? ""}
            className={inputClass}
          >
            <option value="" disabled>
              Choose a kind
            </option>
            {KNOWLEDGE_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Owned by{" "}
          <span className="text-zinc-500">(can&apos;t change later)</span>
          <select
            key={`owner:${start.owner}`}
            name="owner"
            defaultValue={start.owner ?? "organization"}
            className={inputClass}
          >
            <option value="organization">The organization</option>
            {departments.length ? (
              <optgroup label="A department">
                {departments.map((department) => (
                  <option
                    key={department.id}
                    value={`department:${department.id}`}
                  >
                    {department.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {projects.length ? (
              <optgroup label="A project">
                {projects.map((project) => (
                  <option key={project.id} value={`project:${project.id}`}>
                    {project.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </label>
        <label className="block text-sm sm:col-span-2">
          Title
          <input
            name="title"
            required
            maxLength={200}
            defaultValue={start.title}
            placeholder="Incident response"
            className={inputClass}
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          What it&apos;s about <span className="text-zinc-500">(optional)</span>
          <textarea
            name="description"
            rows={2}
            maxLength={2000}
            defaultValue={start.description}
            className={inputClass}
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          Tags{" "}
          <span className="text-zinc-500">
            (comma-separated; letters, digits and hyphens)
          </span>
          <input
            name="tags"
            defaultValue={start.tags}
            placeholder="security, on-call"
            className={inputClass}
          />
        </label>
      </div>
      <ScopeFields
        departments={departments}
        teams={teams}
        projects={projects}
        checked={start}
      />
      <StewardsEditor persons={persons} initial={stewards} />
      <ContentFields start={start} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create it as a draft"}
      </button>
    </form>
  );
}

function ContentFields({
  start,
}: {
  start: Record<string, string | undefined>;
}) {
  return (
    <>
      <label className="block text-sm">
        Content <span className="text-zinc-500">(Markdown)</span>
        <textarea
          name="content"
          required
          rows={20}
          defaultValue={start.content}
          spellCheck
          className={`${inputClass} font-mono text-sm`}
        />
      </label>
      <label className="block text-sm">
        What changed <span className="text-zinc-500">(optional)</span>
        <input
          name="changeSummary"
          maxLength={500}
          defaultValue={start.changeSummary}
          className={inputClass}
        />
      </label>
    </>
  );
}

/** A draft's content: the open draft changed in place, or a new one from `basedOnVersionId`. */
export function DraftForm({
  draft,
  start: initial,
  submitLabel,
}: {
  draft: {
    organizationId: string;
    resourceId: string;
    versionId?: string;
    revision?: number;
  };
  start: Record<string, string>;
  submitLabel: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    saveDraftAction.bind(null, draft),
    {},
  );
  const start = state.values ?? initial;
  return (
    <form action={action} className="space-y-3">
      <Notice state={state} />
      {start.basedOnVersionId ? (
        <input
          type="hidden"
          name="basedOnVersionId"
          value={start.basedOnVersionId}
        />
      ) : null}
      <ContentFields start={start} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}

/** One action on a version with an optional comment. */
function CommentForm({
  action,
  label,
  pendingLabel,
  placeholder,
  primary = false,
  confirmText,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  label: string;
  pendingLabel: string;
  placeholder: string;
  primary?: boolean;
  confirmText?: string;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    action,
    {},
  );
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (confirmText && !confirm(confirmText)) event.preventDefault();
      }}
      className="space-y-2"
    >
      <Notice state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <input
          name="comment"
          maxLength={4000}
          placeholder={placeholder}
          className={`${inputClass} max-w-md`}
        />
        <button
          type="submit"
          disabled={pending}
          className={primary ? buttonClass : secondaryButtonClass}
        >
          {pending ? pendingLabel : label}
        </button>
      </div>
    </form>
  );
}

export function SubmitForm({ version }: { version: VersionRef }) {
  return (
    <CommentForm
      action={submitVersionAction.bind(null, version)}
      label="Submit for review"
      pendingLabel="Submitting…"
      placeholder="A note for the reviewers (optional)"
      primary
    />
  );
}

export function WithdrawForm({ version }: { version: VersionRef }) {
  return (
    <CommentForm
      action={withdrawVersionAction.bind(null, version)}
      label="Withdraw"
      pendingLabel="Withdrawing…"
      placeholder="Why (optional)"
    />
  );
}

export function PublishForm({ version }: { version: VersionRef }) {
  return (
    <CommentForm
      action={publishVersionAction.bind(null, version)}
      label="Publish"
      pendingLabel="Publishing…"
      placeholder="A note (optional)"
      primary
      confirmText="Publish this version? It becomes the authoritative one (the published version is superseded), and Seshat indexes it for people and agents."
    />
  );
}

/** Approve, ask for changes or reject, with a comment. */
export function DecideForm({ version }: { version: VersionRef }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    decideVersionAction.bind(null, version),
    {},
  );
  const start = state.values ?? {};
  return (
    <form action={action} className="space-y-2">
      <Notice state={state} />
      <textarea
        name="comment"
        rows={2}
        maxLength={4000}
        defaultValue={start.comment}
        placeholder="Your comment (needed to ask for changes or reject)"
        className={inputClass}
      />
      <div className="flex flex-wrap gap-2">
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
          value="request_changes"
          disabled={pending}
          className={secondaryButtonClass}
        >
          Request changes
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

/** Title, description and tags. */
export function MetadataForm({
  resource,
  start,
}: {
  resource: ResourceRef;
  start: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    updateResourceAction.bind(null, resource),
    {},
  );
  const values = state.values ?? start;
  return (
    <form action={action} className="space-y-3">
      <Notice state={state} />
      <label className="block text-sm">
        Title
        <input
          name="title"
          required
          maxLength={200}
          defaultValue={values.title}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        What it&apos;s about
        <textarea
          name="description"
          rows={2}
          maxLength={2000}
          defaultValue={values.description}
          className={inputClass}
        />
      </label>
      <label className="block text-sm">
        Tags <span className="text-zinc-500">(comma-separated)</span>
        <input name="tags" defaultValue={values.tags} className={inputClass} />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

export function ScopesForm({
  resource,
  departments,
  teams,
  projects,
  checked,
}: {
  resource: ResourceRef;
  departments: Choice[];
  teams: Choice[];
  projects: Choice[];
  checked: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setScopesAction.bind(null, resource),
    {},
  );
  return (
    <form action={action} className="space-y-3">
      <Notice state={state} />
      <ScopeFields
        departments={departments}
        teams={teams}
        projects={projects}
        checked={checked}
      />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save where it applies"}
      </button>
    </form>
  );
}

export function StewardsForm({
  resource,
  persons,
  stewards,
}: {
  resource: ResourceRef;
  persons: { id: string; name: string; email: string }[];
  stewards: Steward[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setStewardsAction.bind(null, resource),
    {},
  );
  return (
    <form action={action} className="space-y-3">
      <Notice state={state} />
      <StewardsEditor persons={persons} initial={stewards} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save stewards"}
      </button>
    </form>
  );
}

export function ArchiveForm({ resource }: { resource: ResourceRef }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    archiveResourceAction.bind(null, resource),
    {},
  );
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (
          !confirm(
            "Archive it? It's no longer authoritative: Seshat stops returning it, and it can't change any more.",
          )
        )
          event.preventDefault();
      }}
      className="space-y-2"
    >
      <Notice state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <input
          name="reason"
          maxLength={2000}
          placeholder="Why (optional)"
          className={`${inputClass} max-w-md`}
        />
        <button
          type="submit"
          disabled={pending}
          className={secondaryButtonClass}
        >
          {pending ? "Archiving…" : "Archive"}
        </button>
      </div>
    </form>
  );
}
