"use client";

import { useState } from "react";

import {
  Avatar,
  DataTable,
  FilterSelect,
  ListToolbar,
  NameCell,
  None,
  pageOf,
  Pager,
  Pill,
  plural,
  SearchField,
} from "@aether-os/harmonia";

import { roleLabel } from "@/lib/members";
import {
  filterPeople,
  type AccessFilter,
  type AccessState,
  type PersonRow,
} from "@/lib/people";

const PAGE_SIZE = 20;
const MAX_DEPARTMENTS = 2;

const ACCESS_FILTERS: { value: AccessFilter; label: string }[] = [
  { value: "all", label: "Any access" },
  { value: "member", label: "Has access" },
  { value: "no_access", label: "Signed up, no access" },
  { value: "invited", label: "Invited" },
  { value: "not_signed_up", label: "Not signed up" },
];

/** The people: searched, filtered by department and access, and paged in the browser. */
export function PeopleTable({
  rows,
  departments,
  base,
}: {
  rows: PersonRow[];
  /** The active departments, to filter by. */
  departments: { id: string; name: string }[];
  /** `/orgs/<id>/people`. */
  base: string;
}) {
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("all");
  const [access, setAccess] = useState<AccessFilter>("all");
  const [page, setPage] = useState(0);
  const reset =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(0);
    };

  const matching = filterPeople(rows, query, department, access);
  const shown = pageOf(matching, page, PAGE_SIZE);

  return (
    <div className="space-y-4">
      <ListToolbar
        count={`${matching.length} of ${plural(rows.length, "person", "people")}`}
      >
        <SearchField
          label="Search people"
          placeholder="Search people, emails, titles, teams…"
          value={query}
          onChange={reset(setQuery)}
        />
        <FilterSelect
          label="Department"
          value={department}
          onChange={reset(setDepartment)}
          options={[
            { value: "all", label: "All departments" },
            ...departments.map((d) => ({ value: d.id, label: d.name })),
            { value: "none", label: "No department" },
          ]}
        />
        <FilterSelect
          label="Access"
          value={access}
          onChange={reset((value: string) => setAccess(value as AccessFilter))}
          options={ACCESS_FILTERS}
        />
      </ListToolbar>

      <DataTable
        minWidth={820}
        rows={shown.items}
        rowKey={(row) => row.id}
        empty={
          rows.length === 0
            ? "No one yet. Add the first person."
            : "No one matches."
        }
        columns={[
          {
            key: "person",
            label: "Person",
            cell: (row) => (
              <NameCell
                name={row.name}
                detail={row.email}
                icon={<Avatar id={row.id} name={row.name} />}
                href={`${base}/${row.id}`}
              />
            ),
          },
          {
            key: "title",
            label: "Title",
            cell: (row) => row.title ?? <None />,
          },
          {
            key: "departments",
            label: "Departments",
            cell: (row) =>
              row.departments.length === 0 ? (
                <None>None</None>
              ) : (
                <span className="flex flex-wrap gap-1.5">
                  {row.departments.slice(0, MAX_DEPARTMENTS).map((d) => (
                    <span
                      key={d.id}
                      className="rounded-md border border-zinc-200 px-2 py-0.5 text-xs text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      {d.name}
                    </span>
                  ))}
                  {row.departments.length > MAX_DEPARTMENTS ? (
                    <span
                      className="px-1 py-0.5 text-xs text-zinc-500"
                      title={row.departments
                        .slice(MAX_DEPARTMENTS)
                        .map((d) => d.name)
                        .join(", ")}
                    >
                      +{row.departments.length - MAX_DEPARTMENTS}
                    </span>
                  ) : null}
                </span>
              ),
          },
          {
            key: "teams",
            label: "Teams",
            hint: (row) => row.teams.map((t) => t.name).join(", ") || undefined,
            cell: (row) =>
              row.teams.length === 0 ? (
                <None>None</None>
              ) : (
                plural(row.teams.length, "team", "teams")
              ),
          },
          {
            key: "access",
            label: "Access",
            cell: (row) => (
              <>
                <AccessBadge access={row.access} />
                {row.access.kind === "not_signed_up" &&
                (row.invitation?.status === "expired" ||
                  row.invitation?.status === "revoked") ? (
                  <p className="mt-1 text-xs text-zinc-500">
                    Invitation {row.invitation.status}
                  </p>
                ) : null}
              </>
            ),
          },
        ]}
        footer={
          <Pager shown={shown} total={matching.length} onPage={setPage} />
        }
      />
    </div>
  );
}

function AccessBadge({ access }: { access: AccessState }) {
  switch (access.kind) {
    case "member":
      return access.disabled ? (
        <Pill tone="bad">{roleLabel(access.role)} · disabled</Pill>
      ) : (
        <Pill tone="accent" dot>
          {roleLabel(access.role)}
        </Pill>
      );
    case "invited":
      return (
        <Pill
          tone="active"
          hint={
            access.signedUp
              ? "Signed up: the role is theirs once their email address is verified"
              : "Invited: the role is theirs once they sign up"
          }
        >
          Invited · {roleLabel(access.role)}
        </Pill>
      );
    case "no_access":
      return (
        <Pill tone="waiting" hint="Signed up: open them to give access">
          No access yet
        </Pill>
      );
    default:
      return <Pill tone="neutral">Not signed up</Pill>;
  }
}
