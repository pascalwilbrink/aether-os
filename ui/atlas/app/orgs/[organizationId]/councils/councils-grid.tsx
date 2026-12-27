"use client";

import Link from "next/link";
import { useState } from "react";

import {
  AgentIcon,
  ArrowRightIcon,
  CouncilIcon,
  IdBadgeIcon,
} from "@aether-os/design";

import {
  filterCouncils,
  MODE_LABEL,
  type CouncilCard,
  type CouncilStatusFilter,
} from "@/lib/councils";
import { plural, tintOf } from "@/lib/lists";

import { StatusBadge } from "../../../components/detail";
import { FilterSelect, SearchField } from "../../../components/filters";
import { PublicationBadge } from "../../../components/publication-badge";

const MAX_AVATARS = 5;

const created = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });

/** The councils as cards: searched and filtered by status in the browser; each opens its page (`base`). */
export function CouncilsGrid({
  cards,
  base,
}: {
  cards: CouncilCard[];
  base: string;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<CouncilStatusFilter>("active");
  const shown = filterCouncils(cards, query, status);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          label="Search councils"
          placeholder="Search councils, facilitators, members…"
          value={query}
          onChange={setQuery}
        />
        <FilterSelect
          label="Status"
          value={status}
          onChange={(value) => setStatus(value as CouncilStatusFilter)}
          options={[
            { value: "active", label: "Active" },
            { value: "archived", label: "Archived" },
            { value: "all", label: "All statuses" },
          ]}
        />
        <span className="text-sm text-zinc-500">
          {shown.length} of {plural(cards.length, "council", "councils")}
        </span>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-300 px-6 py-16 text-center text-zinc-500 dark:border-zinc-800">
          {cards.length === 0
            ? "No councils yet. Create the first one."
            : "No councils match."}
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

function Card({ card, href }: { card: CouncilCard; href: string }) {
  const extra = card.members.length - MAX_AVATARS;
  return (
    <Link
      href={href}
      className={`group flex h-full flex-col rounded-2xl border border-zinc-200 bg-white p-6 transition-colors hover:border-violet-300 dark:border-zinc-800 dark:bg-[#141418] dark:hover:border-violet-500/40 ${
        card.status === "archived" ? "opacity-70" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={`flex size-12 items-center justify-center rounded-xl ${tintOf(card.id)}`}
        >
          <CouncilIcon />
        </span>
        <span className="flex flex-wrap justify-end gap-2">
          <StatusBadge status={card.status} />
          {card.publication === "published" ? null : (
            <PublicationBadge publication={card.publication} />
          )}
        </span>
      </div>

      <div className="mt-5 flex items-start justify-between gap-4">
        <h2 className="text-lg font-medium text-zinc-900 dark:text-zinc-100">
          {card.name}
        </h2>
        <ArrowRightIcon
          width={16}
          height={16}
          className="mt-1 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:text-violet-500"
        />
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm text-zinc-500">
        {card.description || <span className="italic">No description</span>}
      </p>

      <p className="mt-auto flex items-center gap-2 pt-5 text-sm text-zinc-500">
        <IdBadgeIcon width={16} height={16} className="shrink-0" />
        <span className="truncate">
          {card.facilitator
            ? `Facilitated by ${card.facilitator.name}`
            : "No facilitator yet"}
        </span>
      </p>
      {card.modes.length > 0 ? (
        <p className="mt-2 truncate text-xs text-zinc-400 dark:text-zinc-500">
          {card.modes.map((mode) => MODE_LABEL[mode]).join(" · ")}
        </p>
      ) : null}

      <div className="mt-4 flex items-center justify-between border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <div className="flex -space-x-2">
          {card.members.length === 0 ? (
            <span className="text-sm text-zinc-500">No members yet</span>
          ) : (
            <>
              {card.members.slice(0, MAX_AVATARS).map((member) => (
                <span
                  key={member.id}
                  title={`${member.name} (${member.participation})`}
                  className="flex size-9 items-center justify-center rounded-full border-2 border-white bg-zinc-100 text-zinc-600 dark:border-[#141418] dark:bg-zinc-800 dark:text-zinc-300"
                >
                  <AgentIcon width={15} height={15} />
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
        <span className="text-xs text-zinc-500">
          {plural(card.members.length, "AI member", "AI members")}
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-zinc-500">
        <span>Created {created(card.createdAt)}</span>
        <span>
          {card.version === null ? "Agora" : `Agora · v${card.version}`}
        </span>
      </div>
    </Link>
  );
}
