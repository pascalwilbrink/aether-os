"use client";

import Link from "next/link";
import { useState } from "react";

import {
  BuildingIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FilterIcon,
  SearchIcon,
} from "@aether-os/design";

import {
  filterDepartments,
  type DepartmentRow,
  type StatusFilter,
} from "@/lib/departments";
import { pageOf, plural, tintOf } from "@/lib/lists";

const PAGE_SIZE = 10;

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

/** The departments: searched, filtered by status and paged in the browser. */
export function DepartmentsTable({
  rows,
  base,
}: {
  rows: DepartmentRow[];
  /** `/orgs/<id>/departments`. */
  base: string;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [page, setPage] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const matching = filterDepartments(rows, query, status);
  const shown = pageOf(matching, page, PAGE_SIZE);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-64 flex-1">
          <span className="sr-only">Search departments</span>
          <SearchIcon
            width={18}
            height={18}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-zinc-400"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
            placeholder="Search departments…"
            className="w-full rounded-xl border border-zinc-200 bg-white py-3 pr-4 pl-11 text-sm outline-none placeholder:text-zinc-400 focus:border-violet-400 dark:border-zinc-800 dark:bg-[#141418] dark:focus:border-violet-500/60"
          />
        </label>
        <div className="relative">
          <button
            type="button"
            onClick={() => setFiltersOpen((open) => !open)}
            aria-expanded={filtersOpen}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm hover:border-zinc-300 dark:border-zinc-800 dark:bg-[#141418] dark:hover:border-zinc-700"
          >
            <FilterIcon width={18} height={18} />
            Filters
            {status !== "all" ? (
              <span className="rounded-md bg-violet-100 px-1.5 text-xs text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
                {FILTERS.find((filter) => filter.value === status)?.label}
              </span>
            ) : null}
          </button>
          {filtersOpen ? (
            <div
              role="radiogroup"
              aria-label="Status"
              className="absolute right-0 z-20 mt-2 w-44 rounded-xl border border-zinc-200 bg-white p-1.5 text-sm shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
            >
              <p className="px-2.5 pt-1 pb-1.5 text-xs text-zinc-500">Status</p>
              {FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  role="radio"
                  aria-checked={status === filter.value}
                  onClick={() => {
                    setStatus(filter.value);
                    setPage(0);
                    setFiltersOpen(false);
                  }}
                  className={`block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
                    status === filter.value
                      ? "font-medium text-violet-700 dark:text-violet-300"
                      : ""
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <span className="text-sm text-zinc-500">
          {plural(matching.length, "department", "departments")}
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#141418]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold tracking-[0.15em] text-zinc-500 uppercase dark:border-zinc-800">
                <th className="px-6 py-4 font-semibold">Department</th>
                <th className="px-4 py-4 font-semibold">Teams</th>
                <th className="px-4 py-4 text-right font-semibold">People</th>
                <th className="px-4 py-4 text-right font-semibold">Projects</th>
                <th className="px-6 py-4 font-semibold">Status</th>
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
                      ? "No departments yet. Create the first one."
                      : "No departments match."}
                  </td>
                </tr>
              ) : (
                shown.items.map((row) => (
                  <tr
                    key={row.id}
                    className="group relative hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-4">
                        <span
                          className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${tintOf(row.id)}`}
                        >
                          <BuildingIcon />
                        </span>
                        <div className="min-w-0">
                          {/* The whole row is the link (stretched over it). */}
                          <Link
                            href={`${base}/${row.id}`}
                            className="font-medium text-zinc-900 after:absolute after:inset-0 dark:text-zinc-100"
                          >
                            {row.name}
                          </Link>
                          <p className="mt-0.5 max-w-md truncate text-zinc-500">
                            {row.description || row.slug}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-zinc-600 dark:text-zinc-300">
                      {plural(row.teams, "team", "teams")}
                    </td>
                    <td className="px-4 py-4 text-right text-zinc-600 tabular-nums dark:text-zinc-300">
                      {row.people}
                    </td>
                    <td className="px-4 py-4 text-right text-zinc-600 tabular-nums dark:text-zinc-300">
                      {row.projects}
                    </td>
                    <td className="px-6 py-4">
                      {row.status === "active" ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
                          Active
                        </span>
                      ) : (
                        <span className="rounded-full border border-zinc-200 bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
                          Archived
                        </span>
                      )}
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
