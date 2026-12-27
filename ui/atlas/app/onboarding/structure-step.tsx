"use client";

import { useState } from "react";

import { CloseIcon, PlusIcon } from "@aether-os/design";

import {
  structureError,
  structureRequest,
  type DepartmentRow,
  type Onboarding,
  type TeamRow,
} from "@/lib/onboarding";

import { structureAction } from "./actions";
import { renamed } from "./name-fields";
import { DepartmentChips, StepForm, type StepProps } from "./step-form";
import { FIELD } from "./styles";

const MAX_ROWS = 50;

/** A key no row has yet (the request's own names for its rows). */
const newKey = (prefix: string, rows: { key: string }[]) => {
  let number = rows.length + 1;
  while (rows.some((row) => row.key === `${prefix}-${number}`)) number += 1;
  return `${prefix}-${number}`;
};

export function StructureStep({
  id,
  back,
  maySkip,
  saved,
}: StepProps & { saved: Onboarding["steps"]["structure"] }) {
  const [departments, setDepartments] = useState<DepartmentRow[]>(() =>
    saved.departments.length > 0
      ? saved.departments.map(({ key, name, slug }) => ({ key, name, slug }))
      : [{ key: "department-1", name: "", slug: "" }],
  );
  const [teams, setTeams] = useState<TeamRow[]>(() =>
    saved.teams.map(({ key, name, slug, departmentKeys }) => ({
      key,
      name,
      slug,
      departmentKeys,
    })),
  );
  // What a half-done step made already stays as it is.
  const created = new Set([
    ...saved.departments.filter((d) => d.departmentId).map((d) => d.key),
    ...saved.teams.filter((t) => t.teamId).map((t) => t.key),
  ]);
  const request = structureRequest(departments, teams);

  return (
    <StepForm
      check={() => structureError(request)}
      submit={() => structureAction(id, request)}
      pendingLabel="Creating…"
      back={back}
      skip={maySkip ? { id, step: "structure" } : undefined}
    >
      <Rows
        title="Departments"
        what="department"
        placeholder="e.g. Engineering"
        rows={departments}
        created={created}
        onChange={setDepartments}
        onAdd={() =>
          setDepartments([
            ...departments,
            { key: newKey("department", departments), name: "", slug: "" },
          ])
        }
      />
      <Rows
        title="Teams"
        what="team"
        placeholder="e.g. Platform"
        rows={teams}
        created={created}
        onChange={setTeams}
        onAdd={() =>
          setTeams([
            ...teams,
            {
              key: newKey("team", teams),
              name: "",
              slug: "",
              departmentKeys: [],
            },
          ])
        }
        extra={(team, change) => (
          <DepartmentChips
            label={`Departments of ${team.name || "the team"}`}
            departments={request.departments}
            selected={team.departmentKeys}
            disabled={created.has(team.key)}
            onChange={(departmentKeys) => change({ ...team, departmentKeys })}
          />
        )}
      />
    </StepForm>
  );
}

function Rows<T extends DepartmentRow>({
  title,
  what,
  placeholder,
  rows,
  created,
  onChange,
  onAdd,
  extra,
}: {
  title: string;
  what: string;
  placeholder: string;
  rows: T[];
  created: Set<string>;
  onChange: (rows: T[]) => void;
  onAdd: () => void;
  extra?: (row: T, change: (row: T) => void) => React.ReactNode;
}) {
  const change = (next: T) =>
    onChange(rows.map((row) => (row.key === next.key ? next : row)));
  return (
    <fieldset>
      <legend className="font-medium">{title}</legend>
      <ul className="mt-1 space-y-3">
        {rows.map((row, index) => {
          const fixed = created.has(row.key);
          return (
            <li key={row.key}>
              <div className="flex items-center gap-3">
                <input
                  aria-label={`Name of ${what} ${index + 1}`}
                  value={row.name}
                  disabled={fixed}
                  onChange={(event) =>
                    change({ ...row, ...renamed(row, event.target.value) })
                  }
                  maxLength={200}
                  placeholder={placeholder}
                  className={FIELD}
                />
                <input
                  aria-label={`Slug of ${what} ${index + 1}`}
                  value={row.slug}
                  disabled={fixed}
                  onChange={(event) =>
                    change({ ...row, slug: event.target.value.toLowerCase() })
                  }
                  maxLength={63}
                  spellCheck={false}
                  placeholder="slug"
                  className={`${FIELD} font-mono`}
                />
                <button
                  type="button"
                  disabled={fixed}
                  aria-label={`Remove ${row.name || `${what} ${index + 1}`}`}
                  title={fixed ? "Created already" : undefined}
                  onClick={() =>
                    onChange(rows.filter((r) => r.key !== row.key))
                  }
                  className="mt-2 rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <CloseIcon width={18} height={18} />
                </button>
              </div>
              {extra?.(row, change)}
            </li>
          );
        })}
      </ul>
      <AddButton onClick={onAdd} disabled={rows.length >= MAX_ROWS}>
        Add a {what}
      </AddButton>
    </fieldset>
  );
}

export function AddButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="mt-3 inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-violet-700 hover:bg-violet-500/10 disabled:opacity-50 dark:text-violet-300"
    >
      <PlusIcon width={16} height={16} />
      {children}
    </button>
  );
}
