"use client";

import Link from "next/link";
import { useState } from "react";

import {
  ArrowUpRightIcon,
  BuildingIcon,
  CalendarIcon,
  FolderIcon,
} from "@aether-os/design";

import { plural } from "@/lib/lists";
import {
  filterProjects,
  HEALTH_LABEL,
  type Health,
  type HealthFilter,
  type ProjectCard,
} from "@/lib/projects";
import { initials } from "@/lib/sidebar";

import { FilterSelect, SearchField } from "../../../components/filters";

const MAX_AVATARS = 4;

const HEALTH_STYLE: Record<Health, string> = {
  on_track:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  at_risk:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  completed:
    "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300",
  not_started:
    "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300",
  archived:
    "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
  unknown:
    "border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-400",
};

const HEALTH_FILTERS: { value: HealthFilter; label: string }[] = [
  { value: "open", label: "All open" },
  { value: "on_track", label: "On track" },
  { value: "at_risk", label: "At risk" },
  { value: "not_started", label: "Not started" },
  { value: "completed", label: "Completed" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All statuses" },
];

const dueDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });

/** The projects as cards: searched and filtered by health and department in the browser. */
export function ProjectsGrid({
  cards,
  departments,
  base,
}: {
  cards: ProjectCard[];
  departments: { id: string; name: string }[];
  /** `/orgs/<id>/projects`. */
  base: string;
}) {
  const [query, setQuery] = useState("");
  const [health, setHealth] = useState<HealthFilter>("open");
  const [department, setDepartment] = useState("all");

  const shown = filterProjects(cards, query, health, department);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          label="Search projects"
          placeholder="Search projects, people, departments…"
          value={query}
          onChange={setQuery}
        />
        <FilterSelect
          label="Status"
          value={health}
          onChange={(value) => setHealth(value as HealthFilter)}
          options={HEALTH_FILTERS}
        />
        <FilterSelect
          label="Department"
          value={department}
          onChange={setDepartment}
          options={[
            { value: "all", label: "All departments" },
            ...departments.map((d) => ({ value: d.id, label: d.name })),
            { value: "none", label: "No department" },
          ]}
        />
        <span className="text-sm text-zinc-500">
          {shown.length} of {plural(cards.length, "project", "projects")}
        </span>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-300 px-6 py-16 text-center text-zinc-500 dark:border-zinc-800">
          {cards.length === 0
            ? "No projects yet. Create one in Iris."
            : "No projects match."}
        </p>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {shown.map((card) => (
            <li key={card.id}>
              <Card card={card} href={`${base}/${card.id}`} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Card({ card, href }: { card: ProjectCard; href: string }) {
  const progress = card.progress;
  const extra = card.people.length - MAX_AVATARS;
  const archived = card.health === "archived";
  return (
    <Link
      href={href}
      className={`group flex h-full flex-col rounded-2xl border border-zinc-200 bg-white p-7 transition-colors hover:border-violet-300 dark:border-zinc-800 dark:bg-[#141418] dark:hover:border-violet-500/40 ${
        archived ? "opacity-70" : ""
      }`}
    >
      <div className="flex items-start justify-between">
        <span className="flex size-12 items-center justify-center rounded-xl border border-violet-200 bg-violet-50 text-violet-600 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300">
          <FolderIcon />
        </span>
        <span
          className={`rounded-full border px-3 py-1 text-xs font-medium ${HEALTH_STYLE[card.health]}`}
          title={
            card.health === "unknown" ? "Ergon can't be reached" : undefined
          }
        >
          {HEALTH_LABEL[card.health]}
        </span>
      </div>

      <div className="mt-5 flex items-start justify-between gap-4">
        <h2 className="text-lg font-medium text-zinc-900 dark:text-zinc-100">
          {card.name}
        </h2>
        <ArrowUpRightIcon
          width={16}
          height={16}
          className="mt-1 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-violet-500"
        />
      </div>
      <p className="mt-2 line-clamp-2 text-zinc-500">
        {card.description || <span className="italic">No description</span>}
      </p>

      <p className="mt-auto flex items-center gap-2 pt-6 text-sm text-zinc-500">
        <BuildingIcon width={16} height={16} className="shrink-0" />
        <span className="truncate">
          {card.department?.name ?? "No department"}
        </span>
        {progress && progress.total > 0 ? (
          <>
            <span className="text-zinc-300 dark:text-zinc-700">·</span>
            <span className="shrink-0">
              {plural(
                progress.total - progress.done,
                "open item",
                "open items",
              )}
              {progress.blocked > 0 ? `, ${progress.blocked} blocked` : ""}
            </span>
          </>
        ) : null}
      </p>

      <div className="mt-5 border-t border-zinc-200 pt-5 dark:border-zinc-800">
        <div className="flex items-center justify-between text-sm">
          <span className="text-zinc-500">Progress</span>
          <span className="text-zinc-900 tabular-nums dark:text-zinc-100">
            {progress === null
              ? "—"
              : progress.percent === null
                ? "No work yet"
                : `${progress.percent}%`}
          </span>
        </div>
        <div
          className="mt-2.5 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
          role="progressbar"
          aria-label="Work done"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress?.percent ?? 0}
        >
          <div
            className={`h-full rounded-full ${
              card.health === "at_risk" ? "bg-amber-400" : "bg-violet-500"
            }`}
            style={{ width: `${progress?.percent ?? 0}%` }}
          />
        </div>

        <div className="mt-5 flex items-center justify-between gap-4">
          <div className="flex -space-x-2">
            {card.people.length === 0 ? (
              <span className="text-sm text-zinc-500">
                No one has a role yet
              </span>
            ) : (
              <>
                {card.people.slice(0, MAX_AVATARS).map((person) => (
                  <span
                    key={person.id}
                    title={person.name}
                    className="flex size-9 items-center justify-center rounded-full border-2 border-white bg-zinc-100 text-[11px] font-medium text-zinc-700 dark:border-[#141418] dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {initials(person.name)}
                  </span>
                ))}
                {extra > 0 ? (
                  <span className="flex size-9 items-center justify-center rounded-full border-2 border-white bg-zinc-200 text-[11px] font-medium text-zinc-600 dark:border-[#141418] dark:bg-zinc-700 dark:text-zinc-300">
                    +{extra}
                  </span>
                ) : null}
              </>
            )}
          </div>
          <span className="text-sm text-zinc-500">
            {plural(card.people.length, "person", "people")}
            {card.serviceAccounts > 0
              ? ` · ${plural(card.serviceAccounts, "service account", "service accounts")}`
              : ""}
          </span>
        </div>

        <p className="mt-4 flex items-center gap-2 text-sm text-zinc-500">
          <CalendarIcon width={16} height={16} />
          {progress?.nextDue ? (
            <span
              className={
                progress.overdue > 0 ? "text-amber-600 dark:text-amber-400" : ""
              }
            >
              {progress.overdue > 0 ? "Overdue since" : "Next due"}{" "}
              {dueDate(progress.nextDue)}
            </span>
          ) : (
            "No due dates"
          )}
        </p>
      </div>
    </Link>
  );
}
