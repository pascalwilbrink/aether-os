"use client";

import Link from "next/link";
import { useState } from "react";

import {
  ArrowUpRightIcon,
  AvatarStack,
  BuildingIcon,
  CalendarIcon,
  cardLinkClass,
  FilterSelect,
  FolderIcon,
  IconTile,
  ListToolbar,
  NoItems,
  Pill,
  plural,
  ProgressBar,
  SearchField,
  type Tone,
} from "@aether-os/harmonia";

import {
  filterProjects,
  HEALTH_LABEL,
  type Health,
  type HealthFilter,
  type ProjectCard,
} from "@/lib/projects";

const MAX_AVATARS = 4;

const HEALTH_TONE: Record<Health, Tone> = {
  on_track: "good",
  at_risk: "waiting",
  completed: "active",
  not_started: "neutral",
  archived: "neutral",
  unknown: "neutral",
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
      <ListToolbar
        count={`${shown.length} of ${plural(cards.length, "project", "projects")}`}
      >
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
      </ListToolbar>

      {shown.length === 0 ? (
        <NoItems>
          {cards.length === 0
            ? "No projects yet. Create one in Iris."
            : "No projects match."}
        </NoItems>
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
  const archived = card.health === "archived";
  return (
    <Link
      href={href}
      className={`${cardLinkClass} ${archived ? "opacity-70" : ""}`}
    >
      <div className="flex items-start justify-between">
        <IconTile
          Icon={FolderIcon}
          tint="border border-violet-200 bg-violet-50 text-violet-600 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300"
          large
        />
        <Pill
          tone={HEALTH_TONE[card.health]}
          hint={
            card.health === "unknown" ? "Ergon can't be reached" : undefined
          }
        >
          {HEALTH_LABEL[card.health]}
        </Pill>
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
        <div className="mt-2.5">
          <ProgressBar
            percent={progress?.percent ?? 0}
            label="Work done"
            tone={card.health === "at_risk" ? "waiting" : "accent"}
          />
        </div>

        <div className="mt-5 flex items-center justify-between gap-4">
          <AvatarStack
            items={card.people}
            max={MAX_AVATARS}
            empty="No one has a role yet"
          />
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
