"use client";

import Link from "next/link";
import { useState } from "react";

import {
  ArrowRightIcon,
  BuildingIcon,
  IdBadgeIcon,
  UsersIcon,
} from "@aether-os/design";

import { plural, tintOf } from "@/lib/lists";
import { initials } from "@/lib/sidebar";
import {
  filterTeams,
  type DepartmentFilter,
  type TeamCard,
  type TeamStatusFilter,
} from "@/lib/teams";

import { FilterSelect, SearchField } from "../../../components/filters";

const MAX_AVATARS = 4;

/** The teams as cards: searched and filtered by department and status in the browser. */
export function TeamsGrid({
  cards,
  departments,
  base,
}: {
  cards: TeamCard[];
  /** The active departments, to filter by. */
  departments: { id: string; name: string }[];
  /** `/orgs/<id>/teams`. */
  base: string;
}) {
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState<DepartmentFilter>("all");
  const [status, setStatus] = useState<TeamStatusFilter>("active");

  const shown = filterTeams(cards, query, department, status);
  const ofStatus = cards.filter(
    (card) => status === "all" || card.status === status,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          label="Search teams"
          placeholder="Search teams, members, departments…"
          value={query}
          onChange={setQuery}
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
        <FilterSelect
          label="Status"
          value={status}
          onChange={(value) => setStatus(value as TeamStatusFilter)}
          options={[
            { value: "active", label: "Active" },
            { value: "archived", label: "Archived" },
            { value: "all", label: "All statuses" },
          ]}
        />
        <span className="text-sm text-zinc-500">
          {shown.length} of {plural(ofStatus.length, "team", "teams")}
        </span>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-300 px-6 py-16 text-center text-zinc-500 dark:border-zinc-800">
          {cards.length === 0
            ? "No teams yet. Create the first one."
            : "No teams match."}
        </p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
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

function Card({ card, href }: { card: TeamCard; href: string }) {
  const extra = card.members.length - MAX_AVATARS;
  return (
    <Link
      href={href}
      className="group flex h-full flex-col rounded-2xl border border-zinc-200 bg-white p-6 transition-colors hover:border-violet-300 dark:border-zinc-800 dark:bg-[#141418] dark:hover:border-violet-500/40"
    >
      <div className="flex items-start justify-between">
        <span
          className={`flex size-12 items-center justify-center rounded-xl ${tintOf(card.id)}`}
        >
          <UsersIcon />
        </span>
        {card.status === "active" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
            <span className="size-1.5 rounded-full bg-zinc-400" />
            Archived
          </span>
        )}
      </div>

      <h2 className="mt-5 text-lg font-medium text-zinc-900 dark:text-zinc-100">
        {card.name}
      </h2>
      <p className="mt-1.5 line-clamp-2 text-sm text-zinc-500">
        {card.description || <span className="italic">No description</span>}
      </p>

      <p className="mt-auto flex items-center gap-2 pt-5 text-sm text-zinc-500">
        <BuildingIcon width={16} height={16} className="shrink-0" />
        <span className="truncate">
          {card.departments.length > 0
            ? card.departments.map((d) => d.name).join(", ")
            : "No department"}
        </span>
      </p>

      <div className="mt-4 flex items-center justify-between border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <div className="flex -space-x-2">
          {card.members.length === 0 ? (
            <span className="text-sm text-zinc-500">No members yet</span>
          ) : (
            <>
              {card.members.slice(0, MAX_AVATARS).map((member) => (
                <span
                  key={member.id}
                  title={member.name}
                  className="flex size-9 items-center justify-center rounded-full border-2 border-white bg-zinc-100 text-[11px] font-medium text-zinc-700 dark:border-[#141418] dark:bg-zinc-800 dark:text-zinc-200"
                >
                  {initials(member.name)}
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
        <div className="flex items-center gap-3 text-sm text-zinc-500">
          <span className="flex items-center gap-1.5" title="Members">
            <IdBadgeIcon width={16} height={16} />
            {card.members.length}
          </span>
          <ArrowRightIcon
            width={16}
            height={16}
            className="transition-transform group-hover:translate-x-0.5 group-hover:text-violet-500"
          />
        </div>
      </div>
    </Link>
  );
}
