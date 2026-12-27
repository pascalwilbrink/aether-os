"use client";

import Link from "next/link";
import { useState } from "react";

import { ChevronLeftIcon, ChevronRightIcon } from "@aether-os/design";

import { pageOf, plural, tintOf } from "@/lib/lists";
import { roleLabel } from "@/lib/members";
import {
  filterPeople,
  type AccessFilter,
  type AccessState,
  type PersonRow,
} from "@/lib/people";
import { initials } from "@/lib/sidebar";

import { FilterSelect, SearchField } from "../../../components/filters";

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
      <div className="flex flex-wrap items-center gap-3">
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
        <span className="text-sm text-zinc-500">
          {matching.length} of {plural(rows.length, "person", "people")}
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#141418]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] tracking-[0.15em] text-zinc-500 uppercase dark:border-zinc-800">
                <th className="px-6 py-4 font-semibold">Person</th>
                <th className="px-4 py-4 font-semibold">Title</th>
                <th className="px-4 py-4 font-semibold">Departments</th>
                <th className="px-4 py-4 font-semibold">Teams</th>
                <th className="px-6 py-4 font-semibold">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {shown.items.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-6 py-12 text-center text-zinc-500"
                  >
                    {rows.length === 0
                      ? "No one yet. Add the first person."
                      : "No one matches."}
                  </td>
                </tr>
              ) : (
                shown.items.map((row) => (
                  <tr
                    key={row.id}
                    className="relative hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
                  >
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-3">
                        <span
                          className={`flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${tintOf(row.id)}`}
                        >
                          {initials(row.name)}
                        </span>
                        <div className="min-w-0">
                          {/* The whole row is the link (stretched over it). */}
                          <Link
                            href={`${base}/${row.id}`}
                            className="font-medium text-zinc-900 after:absolute after:inset-0 dark:text-zinc-100"
                          >
                            {row.name}
                          </Link>
                          <p className="truncate text-zinc-500">{row.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-300">
                      {row.title ?? (
                        <span className="text-zinc-400 dark:text-zinc-600">
                          —
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      {row.departments.length === 0 ? (
                        <span className="text-zinc-400 dark:text-zinc-600">
                          None
                        </span>
                      ) : (
                        <span className="flex flex-wrap gap-1.5">
                          {row.departments
                            .slice(0, MAX_DEPARTMENTS)
                            .map((d) => (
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
                      )}
                    </td>
                    <td
                      className="px-4 py-3.5 text-zinc-600 dark:text-zinc-300"
                      title={
                        row.teams.map((t) => t.name).join(", ") || undefined
                      }
                    >
                      {row.teams.length === 0 ? (
                        <span className="text-zinc-400 dark:text-zinc-600">
                          None
                        </span>
                      ) : (
                        plural(row.teams.length, "team", "teams")
                      )}
                    </td>
                    <td className="px-6 py-3.5">
                      <AccessBadge access={row.access} />
                      {row.access.kind === "not_signed_up" &&
                      (row.invitation?.status === "expired" ||
                        row.invitation?.status === "revoked") ? (
                        <p className="mt-1 text-xs text-zinc-500">
                          Invitation {row.invitation.status}
                        </p>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-3.5 text-xs text-zinc-500 dark:border-zinc-800">
          <span>
            Showing {shown.items.length} of {matching.length}{" "}
            {matching.length === 1 ? "record" : "records"}
          </span>
          <div className="flex items-center gap-2">
            {shown.pages > 1 ? (
              <span>
                Page {shown.page + 1} of {shown.pages}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => setPage(shown.page - 1)}
              disabled={shown.page === 0}
              aria-label="Previous page"
              className="rounded-lg border border-zinc-200 p-1.5 hover:bg-zinc-100 disabled:opacity-40 disabled:hover:bg-transparent dark:border-zinc-800 dark:hover:bg-zinc-800"
            >
              <ChevronLeftIcon width={16} height={16} />
            </button>
            <button
              type="button"
              onClick={() => setPage(shown.page + 1)}
              disabled={shown.page >= shown.pages - 1}
              aria-label="Next page"
              className="rounded-lg border border-zinc-200 p-1.5 hover:bg-zinc-100 disabled:opacity-40 disabled:hover:bg-transparent dark:border-zinc-800 dark:hover:bg-zinc-800"
            >
              <ChevronRightIcon width={16} height={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AccessBadge({ access }: { access: AccessState }) {
  const badge =
    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium";
  if (access.kind === "member") {
    return access.disabled ? (
      <span
        className={`${badge} border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300`}
      >
        {roleLabel(access.role)} · disabled
      </span>
    ) : (
      <span
        className={`${badge} border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300`}
      >
        <span className="size-1.5 rounded-full bg-violet-500" />
        {roleLabel(access.role)}
      </span>
    );
  }
  if (access.kind === "invited") {
    return (
      <span
        className={`${badge} border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300`}
        title={
          access.signedUp
            ? "Signed up: the role is theirs once their email address is verified"
            : "Invited: the role is theirs once they sign up"
        }
      >
        Invited · {roleLabel(access.role)}
      </span>
    );
  }
  if (access.kind === "no_access") {
    return (
      <span
        className={`${badge} border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300`}
        title="Signed up: open them to give access"
      >
        No access yet
      </span>
    );
  }
  return (
    <span
      className={`${badge} border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-400`}
    >
      Not signed up
    </span>
  );
}
