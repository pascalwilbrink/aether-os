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
  RELATIONSHIP_TYPES,
  STEWARD_ROLES,
  type Steward,
  type StewardRole,
} from "@/lib/episteme";
import type { KnowledgeResource } from "@/lib/api";

import {
  type FormState,
  type ResourceRef,
  type VersionRef,
  addRelationshipAction,
  archiveResourceAction,
  attachFilesAction,
  classifyResourceAction,
  confirmReviewAction,
  createResourceAction,
  setScheduleAction,
  supersedeAction,
  decideVersionAction,
  publishVersionAction,
  saveDraftAction,
  setAccessAction,
  setScopesAction,
  setStewardsAction,
  submitVersionAction,
  updateResourceAction,
  withdrawVersionAction,
} from "./actions";

type Choice = { id: string; name: string };

/** A published concept that broader and related can name. */
export type ConceptChoice = { id: string; label: string; definition: string };

/** A concept's fields: its labels, definition, examples and neighbours (`conceptFieldsFromForm`). */
function ConceptFieldset({
  start,
  concepts,
}: {
  start: Record<string, string | undefined>;
  concepts: ConceptChoice[];
}) {
  const group = (prefix: "broader" | "related", legend: string) => (
    <fieldset className="space-y-1">
      <legend className="text-sm">{legend}</legend>
      {concepts.length ? (
        <div className="max-h-48 space-y-1 overflow-y-auto rounded border border-zinc-200 p-2 dark:border-zinc-800">
          {concepts.map((concept) => (
            <label
              key={concept.id}
              className="flex items-start gap-2 text-sm"
              title={concept.definition}
            >
              <input
                type="checkbox"
                name={`${prefix}:${concept.id}`}
                defaultChecked={start[`${prefix}:${concept.id}`] === "on"}
                className="mt-1"
              />
              <span>
                {concept.label}
                <span className="block text-xs text-zinc-500">
                  {concept.definition}
                </span>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-sm text-zinc-500">
          No published concepts to name yet.
        </p>
      )}
    </fieldset>
  );
  return (
    <fieldset className="space-y-3 rounded border border-zinc-200 p-3 dark:border-zinc-800">
      <legend className="px-1 text-sm font-medium">The concept</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm sm:col-span-2">
          Term{" "}
          <span className="text-zinc-500">
            (as the organization writes it; also its title)
          </span>
          <input
            name="prefLabel"
            required
            maxLength={200}
            defaultValue={start.prefLabel}
            placeholder="P1 incident"
            className={inputClass}
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          Definition{" "}
          <span className="text-zinc-500">
            (one to three sentences: what agents read first)
          </span>
          <textarea
            name="definition"
            required
            rows={3}
            maxLength={1000}
            defaultValue={start.definition}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Also called <span className="text-zinc-500">(one per line)</span>
          <textarea
            name="altLabels"
            rows={3}
            defaultValue={start.altLabels}
            placeholder={"P1\nSev 1"}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          Hidden labels{" "}
          <span className="text-zinc-500">
            (misspellings lookup should match; one per line)
          </span>
          <textarea
            name="hiddenLabels"
            rows={3}
            defaultValue={start.hiddenLabels}
            className={inputClass}
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          Examples{" "}
          <span className="text-zinc-500">
            (one per line; start with &ldquo;Not:&rdquo; for what it isn&apos;t)
          </span>
          <textarea
            name="examples"
            rows={3}
            defaultValue={start.examples}
            placeholder={
              "Checkout is down for every customer.\nNot: a typo on the pricing page"
            }
            className={inputClass}
          />
        </label>
        {group("broader", "A kind or part of")}
        {group("related", "Related")}
        <label className="block text-sm">
          The same concept elsewhere{" "}
          <span className="text-zinc-500">(IRIs, one per line)</span>
          <textarea
            name="exactMatch"
            rows={2}
            defaultValue={start.exactMatch}
            className={inputClass}
          />
        </label>
        <label className="block text-sm">
          A near concept elsewhere{" "}
          <span className="text-zinc-500">(IRIs, one per line)</span>
          <textarea
            name="closeMatch"
            rows={2}
            defaultValue={start.closeMatch}
            className={inputClass}
          />
        </label>
        <label className="block text-sm sm:col-span-2">
          Schema of the data it names{" "}
          <span className="text-zinc-500">(optional: a URL)</span>
          <input
            name="schemaRef"
            maxLength={500}
            defaultValue={start.schemaRef}
            className={inputClass}
          />
        </label>
      </div>
    </fieldset>
  );
}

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

type MetadataFieldChoice = {
  key: string;
  label: string;
  description?: string | null;
  type: "text" | "number" | "date" | "boolean" | "select" | "url";
  required?: boolean;
  options?: string[] | null;
};

/** A kind's metadata fields (Atlas's Taxonomy): the category, then one input per field (`meta:<key>`). */
export function ClassificationFields({
  categories,
  fields,
  start,
}: {
  categories: Choice[];
  fields: MetadataFieldChoice[];
  start: Record<string, string | undefined>;
}) {
  if (categories.length === 0 && fields.length === 0) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {categories.length ? (
        <label className="block text-sm sm:col-span-2">
          Category <span className="text-zinc-500">(optional)</span>
          <select
            key={`category:${start.categoryId ?? ""}`}
            name="categoryId"
            defaultValue={start.categoryId ?? ""}
            className={inputClass}
          >
            <option value="">None</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {fields.map((field) => {
        const name = `meta:${field.key}`;
        const label = (
          <>
            {field.label}
            {field.required ? null : (
              <span className="text-zinc-500"> (optional)</span>
            )}
            {field.description ? (
              <span className="block text-xs text-zinc-500">
                {field.description}
              </span>
            ) : null}
          </>
        );
        if (field.type === "boolean") {
          return (
            <label key={field.key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name={name}
                defaultChecked={start[name] === "true" || start[name] === "on"}
              />
              {field.label}
            </label>
          );
        }
        if (field.type === "select") {
          return (
            <label key={field.key} className="block text-sm">
              {label}
              <select
                key={`${name}:${start[name] ?? ""}`}
                name={name}
                required={field.required}
                defaultValue={start[name] ?? ""}
                className={inputClass}
              >
                <option value="">Choose</option>
                {(field.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          );
        }
        return (
          <label key={field.key} className="block text-sm">
            {label}
            <input
              name={name}
              type={
                field.type === "url"
                  ? "url"
                  : field.type === "date"
                    ? "date"
                    : field.type === "number"
                      ? "number"
                      : "text"
              }
              step={field.type === "number" ? "any" : undefined}
              required={field.required}
              maxLength={field.type === "text" ? 2000 : undefined}
              defaultValue={start[name]}
              className={inputClass}
            />
          </label>
        );
      })}
    </div>
  );
}

/** Its category and its kind's metadata. */
export function ClassifyForm({
  resource,
  categories,
  fields,
  start,
}: {
  resource: Parameters<typeof classifyResourceAction>[0];
  categories: Choice[];
  fields: MetadataFieldChoice[];
  start: Record<string, string>;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    classifyResourceAction.bind(null, resource),
    {},
  );
  return (
    <form action={action} className="space-y-3">
      <Notice state={state} />
      <ClassificationFields
        categories={categories}
        fields={fields}
        start={state.values ?? start}
      />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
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
  concepts,
  categories = [],
  schemas = [],
}: {
  organizationId: string;
  persons: { id: string; name: string; email: string }[];
  departments: Choice[];
  teams: Choice[];
  projects: Choice[];
  start: Record<string, string>;
  initialStewards: Steward[];
  /** For a new concept: the published concepts it may name. */
  concepts?: ConceptChoice[];
  /** The organization's categories and each kind's metadata fields. */
  categories?: Choice[];
  schemas?: { knowledgeType: string; fields: MetadataFieldChoice[] }[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    createResourceAction.bind(null, organizationId),
    {},
  );
  const start = state.values ?? initial;
  const [kind, setKind] = useState(
    concepts ? "concept" : (start.knowledgeType ?? ""),
  );
  const metadataFields =
    schemas.find((schema) => schema.knowledgeType === kind)?.fields ?? [];
  let stewards = initialStewards;
  try {
    if (state.values?.stewards) stewards = JSON.parse(state.values.stewards);
  } catch {}
  return (
    <form action={action} className="space-y-4">
      <Notice state={state} />
      <div className="grid gap-3 sm:grid-cols-2">
        {concepts ? (
          <input type="hidden" name="knowledgeType" value="concept" />
        ) : (
          <label className="block text-sm">
            Kind
            <select
              key={`type:${start.knowledgeType}`}
              name="knowledgeType"
              required
              defaultValue={start.knowledgeType ?? ""}
              onChange={(event) => setKind(event.target.value)}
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
        )}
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
        {concepts ? null : (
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
        )}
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
      <ClassificationFields
        categories={categories}
        fields={metadataFields}
        start={start}
      />
      <ScopeFields
        departments={departments}
        teams={teams}
        projects={projects}
        checked={start}
      />
      <StewardsEditor persons={persons} initial={stewards} />
      {concepts ? <ConceptFieldset start={start} concepts={concepts} /> : null}
      <ContentFields start={start} optional={Boolean(concepts)} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Creating…" : "Create it as a draft"}
      </button>
    </form>
  );
}

function ContentFields({
  start,
  optional = false,
}: {
  start: Record<string, string | undefined>;
  optional?: boolean;
}) {
  return (
    <>
      <label className="block text-sm">
        {optional ? "Explanation" : "Content"}{" "}
        <span className="text-zinc-500">
          (Markdown{optional ? ", optional" : ""})
        </span>
        <textarea
          name="content"
          required={!optional}
          rows={optional ? 8 : 20}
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
  concepts,
}: {
  draft: {
    organizationId: string;
    resourceId: string;
    versionId?: string;
    revision?: number;
  };
  start: Record<string, string>;
  submitLabel: string;
  /** For a concept: the published concepts it may name (itself left out). */
  concepts?: ConceptChoice[];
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
      {concepts ? (
        <>
          <input type="hidden" name="knowledgeType" value="concept" />
          <ConceptFieldset start={start} concepts={concepts} />
        </>
      ) : null}
      <ContentFields start={start} optional={Boolean(concepts)} />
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

export function AccessForm({
  resource,
  persons,
  teams,
  departments,
  access,
}: {
  resource: ResourceRef;
  persons: { id: string; name: string; email: string }[];
  teams: Choice[];
  departments: Choice[];
  access: KnowledgeResource["access"];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setAccessAction.bind(null, resource),
    {},
  );
  const [mode, setMode] = useState(access.mode);
  const accounts = access.serviceAccounts ?? [];
  const groups: [
    string,
    "person" | "team" | "department",
    Choice[],
    string[],
  ][] = [
    ["Persons", "person", persons, access.persons ?? []],
    ["Teams", "team", teams, access.teams ?? []],
    ["Departments", "department", departments, access.departments ?? []],
  ];
  return (
    <form action={action} className="space-y-3 text-sm">
      <Notice state={state} />
      <fieldset className="space-y-1">
        <legend className="sr-only">Who may read it</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="access:mode"
            value="organization"
            checked={mode === "organization"}
            onChange={() => setMode("organization")}
          />
          Everyone who may read the organization&apos;s knowledge
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="access:mode"
            value="restricted"
            checked={mode === "restricted"}
            onChange={() => setMode("restricted")}
          />
          Only its stewards, those named here, and whoever governs it
        </label>
      </fieldset>
      <div
        className={
          mode === "restricted" ? "grid gap-3 sm:grid-cols-3" : "hidden"
        }
      >
        {groups.map(([label, kind, choices, named]) => (
          <div key={kind}>
            <p className="text-xs text-zinc-500">{label}</p>
            {choices.length === 0 ? (
              <p className="text-xs text-zinc-500">None</p>
            ) : (
              choices.map((choice) => (
                <label key={choice.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    name={`access:${kind}:${choice.id}`}
                    defaultChecked={named.includes(choice.id)}
                  />
                  {choice.name}
                </label>
              ))
            )}
          </div>
        ))}
      </div>
      {accounts.map((id) => (
        <input
          key={id}
          type="hidden"
          name={`access:account:${id}`}
          value="on"
        />
      ))}
      {mode === "restricted" && accounts.length ? (
        <p className="text-xs text-zinc-500">
          And {accounts.length} service account
          {accounts.length === 1 ? "" : "s"}, kept as they are.
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save who may read it"}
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

/** The published version is still right (when its review is due). */
export function ConfirmReviewForm({ resource }: { resource: ResourceRef }) {
  return (
    <CommentForm
      action={confirmReviewAction.bind(null, resource)}
      label="Confirm it's still right"
      pendingLabel="Confirming…"
      placeholder="A note for the record (optional)"
      primary
    />
  );
}

/** How often it's reviewed, and when it expires. */
export function ScheduleForm({
  resource,
  start,
}: {
  resource: ResourceRef;
  start: { reviewIntervalDays: string; expiresAt: string };
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    setScheduleAction.bind(null, resource),
    {},
  );
  const values = state.values ?? start;
  return (
    <form action={action} className="space-y-3">
      <Notice state={state} />
      <div className="flex flex-wrap gap-4">
        <label className="space-y-1 text-sm">
          <span className="block">Review every (days)</span>
          <input
            name="reviewIntervalDays"
            type="number"
            min={1}
            max={3650}
            defaultValue={values.reviewIntervalDays}
            placeholder="Never"
            className={`${inputClass} w-40`}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block">Expires after</span>
          <input
            name="expiresAt"
            type="date"
            defaultValue={values.expiresAt}
            className={`${inputClass} w-48`}
          />
        </label>
      </div>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Saving…" : "Save the schedule"}
      </button>
    </form>
  );
}

/** Replaced by another published resource. */
export function SupersedeForm({
  resource,
  candidates,
}: {
  resource: ResourceRef;
  candidates: Choice[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    supersedeAction.bind(null, resource),
    {},
  );
  const values = state.values ?? {};
  if (candidates.length === 0)
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        No other published resource of the organization to replace it with.
      </p>
    );
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (
          !confirm(
            "Replace it? It stops being authoritative, Seshat stops returning it, and from then on it can only be archived.",
          )
        )
          event.preventDefault();
      }}
      className="space-y-2"
    >
      <Notice state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <select
          name="byResourceId"
          defaultValue={values.byResourceId ?? ""}
          className={`${inputClass} max-w-xs`}
        >
          <option value="">Replaced by…</option>
          {candidates.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}
            </option>
          ))}
        </select>
        <input
          name="reason"
          maxLength={2000}
          defaultValue={values.reason}
          placeholder="Why (optional)"
          className={`${inputClass} max-w-xs`}
        />
        <button
          type="submit"
          disabled={pending}
          className={secondaryButtonClass}
        >
          {pending ? "Replacing…" : "Replace it"}
        </button>
      </div>
    </form>
  );
}

/** A link from this resource to another the person can read. */
export function RelationshipForm({
  resource,
  candidates,
}: {
  resource: ResourceRef;
  candidates: Choice[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    addRelationshipAction.bind(null, resource),
    {},
  );
  const values = state.values ?? {};
  return (
    <form action={action} className="space-y-2">
      <Notice state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <select
          name="type"
          defaultValue={values.type ?? "depends_on"}
          className={`${inputClass} w-44`}
        >
          {RELATIONSHIP_TYPES.map((type) => (
            <option key={type.value} value={type.value}>
              {type.outgoing}
            </option>
          ))}
        </select>
        <select
          name="toResourceId"
          defaultValue={values.toResourceId ?? ""}
          className={`${inputClass} max-w-xs`}
        >
          <option value="">Which resource…</option>
          {candidates.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending}
          className={secondaryButtonClass}
        >
          {pending ? "Linking…" : "Add the link"}
        </button>
      </div>
    </form>
  );
}

/** Files attached to a draft (kept in Loculus, part of what's reviewed). */
export function AttachFilesForm({ version }: { version: VersionRef }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    attachFilesAction.bind(null, version),
    {},
  );
  return (
    <form action={action} className="space-y-2">
      <Notice state={state} />
      <div className="flex flex-wrap items-center gap-2">
        <input name="files" type="file" multiple className="text-sm" />
        <button
          type="submit"
          disabled={pending}
          className={secondaryButtonClass}
        >
          {pending ? "Uploading…" : "Attach"}
        </button>
      </div>
    </form>
  );
}
