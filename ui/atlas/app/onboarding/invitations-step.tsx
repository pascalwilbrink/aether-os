"use client";

import { useState } from "react";

import { CloseIcon } from "@aether-os/design";

import {
  invitationRows,
  invitationsError,
  type InvitationRow,
  type Onboarding,
} from "@/lib/onboarding";

import { invitationsAction } from "./actions";
import { DepartmentChips, StepForm, type StepProps } from "./step-form";
import { FIELD } from "./styles";
import { AddButton } from "./structure-step";

/** A row with an ID of its own, for React (names and addresses change). */
type Row = InvitationRow & { row: number };

const empty = (row: number): Row => ({
  row,
  name: "",
  email: "",
  role: "member",
  departmentKeys: [],
});

export function InvitationsStep({
  id,
  back,
  maySkip,
  departments,
  saved,
}: StepProps & {
  departments: { key: string; name: string }[];
  saved: Onboarding["steps"]["invitations"]["invitations"];
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    saved.length > 0
      ? saved.map(({ name, email, role, departmentKeys }, row) => ({
          row,
          name,
          email,
          role,
          departmentKeys,
        }))
      : [empty(0)],
  );
  // Whoever a half-done step recorded already stays as they are.
  const recorded = new Set(
    saved.filter((person) => person.personId).map((person) => person.email),
  );
  const change = (next: Row) =>
    setRows(rows.map((row) => (row.row === next.row ? next : row)));
  const request = invitationRows(
    rows.map(({ name, email, role, departmentKeys }) => ({
      name,
      email,
      role,
      departmentKeys,
    })),
  );

  return (
    <StepForm
      check={() => invitationsError(request)}
      submit={() => invitationsAction(id, { invitations: request })}
      submitLabel="Send invitations"
      pendingLabel="Inviting…"
      back={back}
      skip={maySkip ? { id, step: "invitations" } : undefined}
    >
      <ul className="space-y-5">
        {rows.map((row, index) => {
          const fixed = recorded.has(row.email);
          const who = row.name || `colleague ${index + 1}`;
          return (
            <li key={row.row}>
              <div className="flex flex-wrap items-center gap-x-3 sm:flex-nowrap">
                <input
                  aria-label={`Name of colleague ${index + 1}`}
                  value={row.name}
                  disabled={fixed}
                  onChange={(event) =>
                    change({ ...row, name: event.target.value })
                  }
                  maxLength={200}
                  placeholder="Name"
                  className={FIELD}
                />
                <input
                  type="email"
                  aria-label={`Email address of colleague ${index + 1}`}
                  value={row.email}
                  disabled={fixed}
                  onChange={(event) =>
                    change({ ...row, email: event.target.value })
                  }
                  maxLength={320}
                  placeholder="name@company.com"
                  className={FIELD}
                />
                <select
                  aria-label={`Role of colleague ${index + 1}`}
                  value={row.role}
                  disabled={fixed}
                  onChange={(event) =>
                    change({ ...row, role: event.target.value as Row["role"] })
                  }
                  className={`${FIELD} max-w-36`}
                >
                  <option value="admin">Admin</option>
                  <option value="member">Member</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button
                  type="button"
                  disabled={fixed}
                  aria-label={`Remove ${who}`}
                  title={fixed ? "Recorded already" : undefined}
                  onClick={() => setRows(rows.filter((r) => r.row !== row.row))}
                  className="mt-2 rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <CloseIcon width={18} height={18} />
                </button>
              </div>
              <DepartmentChips
                label={`Departments of ${who}`}
                departments={departments}
                selected={row.departmentKeys}
                disabled={fixed}
                onChange={(departmentKeys) =>
                  change({ ...row, departmentKeys })
                }
              />
            </li>
          );
        })}
      </ul>
      <AddButton
        disabled={rows.length >= 50}
        onClick={() =>
          setRows([...rows, empty(Math.max(-1, ...rows.map((r) => r.row)) + 1)])
        }
      >
        Add a colleague
      </AddButton>
    </StepForm>
  );
}
