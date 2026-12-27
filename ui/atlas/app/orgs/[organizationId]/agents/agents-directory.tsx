"use client";

import Link from "next/link";
import { useState } from "react";

import {
  AgentIcon,
  ArrowRightIcon,
  GridIcon,
  ListIcon,
  PulseIcon,
  storeValue,
  useStoredValue,
} from "@aether-os/design";

import {
  chipsOf,
  filterAgents,
  type AgentCard,
  type AgentStatusFilter,
  type PublicationFilter,
} from "@/lib/agents";
import { timeAgo } from "@/lib/dashboard";
import { plural, tintOf } from "@/lib/lists";

import { FilterSelect, SearchField } from "../../../components/filters";
import { PublicationBadge } from "../../../components/publication-badge";

const MAX_CHIPS = 4;
const VIEW_KEY = "atlas-agents-view";

/**
 * The agents as cards or a list: searched and filtered by status and
 * publication in the browser. Each opens the agent's page (`base`).
 */
export function AgentsDirectory({
  cards,
  base,
}: {
  cards: AgentCard[];
  base: string;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<AgentStatusFilter>("active");
  const [publication, setPublication] = useState<PublicationFilter>("all");
  // Cards or a list, remembered in this browser.
  const view = useStoredValue(VIEW_KEY) === "list" ? "list" : "grid";
  const choose = (next: "grid" | "list") => storeValue(VIEW_KEY, next);

  const shown = filterAgents(cards, query, status, publication);
  const now = new Date();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          label="Search agents"
          placeholder="Search agents, models, capabilities, tools…"
          value={query}
          onChange={setQuery}
        />
        <FilterSelect
          label="Status"
          value={status}
          onChange={(value) => setStatus(value as AgentStatusFilter)}
          options={[
            { value: "active", label: "Active" },
            { value: "archived", label: "Archived" },
            { value: "all", label: "All statuses" },
          ]}
        />
        <FilterSelect
          label="Publication"
          value={publication}
          onChange={(value) => setPublication(value as PublicationFilter)}
          options={[
            { value: "all", label: "Any version" },
            { value: "published", label: "Published" },
            { value: "draft", label: "Draft only" },
            { value: "none", label: "No versions" },
          ]}
        />
        <div
          role="radiogroup"
          aria-label="View"
          className="inline-flex rounded-xl border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-[#141418]"
        >
          {(
            [
              ["grid", "Cards", GridIcon],
              ["list", "List", ListIcon],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={view === value}
              title={label}
              onClick={() => choose(value)}
              className={`rounded-lg p-2 ${
                view === value
                  ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                  : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              }`}
            >
              <Icon width={18} height={18} />
              <span className="sr-only">{label}</span>
            </button>
          ))}
        </div>
        <span className="text-sm text-zinc-500">
          {shown.length} of {plural(cards.length, "agent", "agents")}
        </span>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-zinc-300 px-6 py-16 text-center text-zinc-500 dark:border-zinc-800">
          {cards.length === 0
            ? "No agents yet. Create the first one."
            : "No agents match."}
        </p>
      ) : view === "grid" ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {shown.map((card) => (
            <li key={card.id}>
              <Card card={card} href={`${base}/${card.id}`} now={now} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-[#141418]">
          {shown.map((card) => (
            <li key={card.id}>
              <Link
                href={`${base}/${card.id}`}
                className="flex items-center gap-4 px-6 py-4 hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
              >
                <span
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tintOf(card.id)}`}
                >
                  <AgentIcon width={18} height={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-zinc-900 dark:text-zinc-100">
                    {card.name}
                  </span>
                  <span className="block truncate text-sm text-zinc-500">
                    {subtitle(card)}
                  </span>
                </span>
                <span className="hidden max-w-xs truncate text-sm text-zinc-500 md:block">
                  {chipsOf(card).join(", ")}
                </span>
                <PublicationBadge publication={card.publication} />
                <ArrowRightIcon
                  width={16}
                  height={16}
                  className="shrink-0 text-zinc-400"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const subtitle = (card: AgentCard) =>
  card.version === null
    ? card.drafts > 0
      ? plural(card.drafts, "draft", "drafts")
      : "No versions yet"
    : `${card.model} · v${card.version}`;

function Card({
  card,
  href,
  now,
}: {
  card: AgentCard;
  href: string;
  now: Date;
}) {
  const chips = chipsOf(card);
  return (
    <Link
      href={href}
      className={`group flex h-full flex-col rounded-2xl border border-zinc-200 bg-white p-7 transition-colors hover:border-violet-300 dark:border-zinc-800 dark:bg-[#141418] dark:hover:border-violet-500/40 ${
        card.status === "archived" ? "opacity-70" : ""
      }`}
    >
      <div className="flex items-start gap-4">
        <span
          className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${tintOf(card.id)}`}
        >
          <AgentIcon />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-medium text-zinc-900 dark:text-zinc-100">
            {card.name}
          </h2>
          <p className="mt-0.5 truncate text-sm text-zinc-500">
            {subtitle(card)}
          </p>
        </div>
        <ArrowRightIcon
          width={16}
          height={16}
          className="mt-1 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:text-violet-500"
        />
      </div>

      <p className="mt-5 line-clamp-2 text-zinc-500">
        {card.description || <span className="italic">No description</span>}
      </p>

      <div className="mt-5 flex min-h-8 flex-wrap gap-2">
        {chips.slice(0, MAX_CHIPS).map((chip) => (
          <span
            key={chip}
            className="rounded-lg border border-zinc-200 px-3 py-1 text-xs text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
          >
            {chip}
          </span>
        ))}
        {chips.length > MAX_CHIPS ? (
          <span
            className="px-1 py-1 text-xs text-zinc-500"
            title={chips.slice(MAX_CHIPS).join(", ")}
          >
            +{chips.length - MAX_CHIPS}
          </span>
        ) : null}
      </div>

      <div className="mt-auto pt-5">
        <div className="flex items-center justify-between gap-4 border-t border-zinc-200 pt-5 dark:border-zinc-800">
          <span className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
            <span
              className={`size-2 rounded-full ${card.status === "active" ? "bg-emerald-500" : "bg-zinc-400"}`}
            />
            {card.status === "active" ? "Active" : "Archived"}
          </span>
          <PublicationBadge publication={card.publication} />
        </div>
        <div className="mt-4 flex items-center justify-between text-sm text-zinc-500">
          <span className="flex items-center gap-2">
            <PulseIcon width={16} height={16} />
            Updated {timeAgo(card.updatedAt, now)}
          </span>
          <span className="flex items-center gap-2">
            <AgentIcon width={16} height={16} />
            {plural(card.versions, "version", "versions")}
          </span>
        </div>
      </div>
    </Link>
  );
}
