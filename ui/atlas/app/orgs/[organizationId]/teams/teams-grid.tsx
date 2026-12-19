"use client";

import Link from "next/link";
import { useState } from "react";

import {
  ArrowRightIcon,
  AvatarStack,
  BuildingIcon,
  cardLinkClass,
  FilterSelect,
  IconTile,
  IdBadgeIcon,
  ListToolbar,
  NoItems,
  plural,
  SearchField,
  StatusBadge,
  tintOf,
  UsersIcon,
} from "@aether-os/harmonia";

import {
  filterTeams,
  type DepartmentFilter,
  type TeamCard,
  type TeamStatusFilter,
} from "@/lib/teams";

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
      <ListToolbar
        count={`${shown.length} of ${plural(ofStatus.length, "team", "teams")}`}
      >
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
      </ListToolbar>

      {shown.length === 0 ? (
        <NoItems>
          {cards.length === 0
            ? "No teams yet. Create the first one."
            : "No teams match."}
        </NoItems>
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
  return (
    <Link href={href} className={cardLinkClass}>
      <div className="flex items-start justify-between">
        <IconTile Icon={UsersIcon} tint={tintOf(card.id)} large />
        <StatusBadge status={card.status} />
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
        <AvatarStack
          items={card.members}
          max={MAX_AVATARS}
          empty="No members yet"
        />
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
