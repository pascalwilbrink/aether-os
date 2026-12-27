"use client";

import Link from "next/link";
import { useState } from "react";

import { ChevronLeftIcon, ChevronRightIcon, ChipIcon } from "@aether-os/design";

import { pageOf, plural } from "@/lib/lists";
import {
  filterModels,
  price,
  providerLabel,
  PROVIDERS,
  tokens,
  usd,
  type ModelRow,
  type ModelStatusFilter,
} from "@/lib/models";

import { FilterSelect, SearchField } from "../../../components/filters";

const PAGE_SIZE = 15;

const PROVIDER_TINT: Record<string, string> = {
  anthropic:
    "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
  openai:
    "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
  google: "bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300",
  mistral:
    "bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
  ollama: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
};

const STATUS: Record<
  ModelRow["status"],
  { label: string; className: string; hint: string }
> = {
  active: {
    label: "Available",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
    hint: "New agent versions can choose it",
  },
  deprecated: {
    label: "Deprecated",
    className:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
    hint: "Versions that have it keep running; new ones can't choose it",
  },
  retired: {
    label: "Retired",
    className:
      "border-zinc-200 bg-zinc-100 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
    hint: "The gateway refuses to call it",
  },
};

/** Pylon's catalogue: searched, filtered by provider and status, and paged in the browser. */
export function ModelsTable({
  rows,
  agentsBase,
}: {
  rows: ModelRow[];
  agentsBase: string;
}) {
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("all");
  const [status, setStatus] = useState<ModelStatusFilter>("active");
  const [page, setPage] = useState(0);
  const reset =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(0);
    };

  const matching = filterModels(rows, query, provider, status);
  const shown = pageOf(matching, page, PAGE_SIZE);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          label="Search models"
          placeholder="Search models & providers…"
          value={query}
          onChange={reset(setQuery)}
        />
        <FilterSelect
          label="Provider"
          value={provider}
          onChange={reset(setProvider)}
          options={[
            { value: "all", label: "All providers" },
            ...PROVIDERS.filter((p) => p !== "ollama").map((p) => ({
              value: p,
              label: providerLabel(p),
            })),
          ]}
        />
        <FilterSelect
          label="Status"
          value={status}
          onChange={reset((value: string) =>
            setStatus(value as ModelStatusFilter),
          )}
          options={[
            { value: "active", label: "Available" },
            { value: "deprecated", label: "Deprecated" },
            { value: "retired", label: "Retired" },
            { value: "all", label: "All statuses" },
          ]}
        />
        <span className="text-sm text-zinc-500">
          {matching.length} of {plural(rows.length, "model", "models")}
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#141418]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-[11px] tracking-[0.15em] text-zinc-500 uppercase dark:border-zinc-800">
                <th className="px-6 py-4 font-semibold">Model</th>
                <th className="px-4 py-4 font-semibold">Provider</th>
                <th className="px-4 py-4 font-semibold">Context / output</th>
                <th className="px-4 py-4 font-semibold">Price in / out</th>
                <th className="px-4 py-4 font-semibold">Used by</th>
                <th className="px-4 py-4 text-right font-semibold">
                  Cost today
                </th>
                <th className="px-4 py-4 text-right font-semibold">
                  This month
                </th>
                <th className="px-6 py-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {shown.items.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-6 py-12 text-center text-zinc-500"
                  >
                    {rows.length === 0
                      ? "The catalogue is empty."
                      : "No models match."}
                  </td>
                </tr>
              ) : (
                shown.items.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
                  >
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-3">
                        <span
                          className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${PROVIDER_TINT[row.provider] ?? PROVIDER_TINT.ollama}`}
                        >
                          <ChipIcon width={18} height={18} />
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium text-zinc-900 dark:text-zinc-100">
                            {row.name}
                          </p>
                          <p className="truncate font-mono text-xs text-zinc-500">
                            {row.model}
                            {row.kind === "embedding" ? " · embeddings" : ""}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-300">
                      {providerLabel(row.provider)}
                    </td>
                    <td className="px-4 py-3.5 text-zinc-600 tabular-nums dark:text-zinc-300">
                      {tokens(row.contextWindow)} /{" "}
                      {tokens(row.maxOutputTokens)}
                    </td>
                    <td
                      className="px-4 py-3.5 text-zinc-600 tabular-nums dark:text-zinc-300"
                      title="US dollars per million tokens"
                    >
                      {row.inputPrice && row.outputPrice
                        ? `${price(row.inputPrice)} / ${price(row.outputPrice)}`
                        : "No price"}
                    </td>
                    <td className="px-4 py-3.5 text-zinc-600 dark:text-zinc-300">
                      {row.agents.length === 0 ? (
                        <span className="text-zinc-400 dark:text-zinc-600">
                          —
                        </span>
                      ) : row.agents.length === 1 ? (
                        <Link
                          href={`${agentsBase}/${row.agents[0].id}`}
                          className="hover:text-violet-600 hover:underline dark:hover:text-violet-400"
                        >
                          {row.agents[0].name}
                        </Link>
                      ) : (
                        <span title={row.agents.map((a) => a.name).join(", ")}>
                          {plural(row.agents.length, "agent", "agents")}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right text-zinc-600 tabular-nums dark:text-zinc-300">
                      {usd(row.costToday)}
                    </td>
                    <td
                      className="px-4 py-3.5 text-right text-zinc-600 tabular-nums dark:text-zinc-300"
                      title={plural(row.callsMonth, "call", "calls")}
                    >
                      {usd(row.costMonth)}
                    </td>
                    <td className="px-6 py-3.5">
                      <span
                        title={STATUS[row.status].hint}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium ${STATUS[row.status].className}`}
                      >
                        {STATUS[row.status].label}
                      </span>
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
