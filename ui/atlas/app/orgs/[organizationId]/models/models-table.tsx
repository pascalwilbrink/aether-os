"use client";

import Link from "next/link";
import { useState } from "react";

import {
  ChipIcon,
  DataTable,
  FilterSelect,
  IconTile,
  ListToolbar,
  NameCell,
  None,
  pageOf,
  Pager,
  Pill,
  plural,
  SearchField,
  type Tone,
} from "@aether-os/harmonia";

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
  { label: string; tone: Tone; hint: string }
> = {
  active: {
    label: "Available",
    tone: "good",
    hint: "New agent versions can choose it",
  },
  deprecated: {
    label: "Deprecated",
    tone: "waiting",
    hint: "Versions that have it keep running; new ones can't choose it",
  },
  retired: {
    label: "Retired",
    tone: "neutral",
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
      <ListToolbar
        count={`${matching.length} of ${plural(rows.length, "model", "models")}`}
      >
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
      </ListToolbar>

      <DataTable
        minWidth={960}
        rows={shown.items}
        rowKey={(row) => row.id}
        empty={
          rows.length === 0 ? "The catalogue is empty." : "No models match."
        }
        columns={[
          {
            key: "model",
            label: "Model",
            cell: (row) => (
              <NameCell
                name={row.name}
                detail={
                  <span className="font-mono text-xs">
                    {row.model}
                    {row.kind === "embedding" ? " · embeddings" : ""}
                  </span>
                }
                icon={
                  <IconTile
                    Icon={ChipIcon}
                    tint={PROVIDER_TINT[row.provider] ?? PROVIDER_TINT.ollama}
                  />
                }
              />
            ),
          },
          {
            key: "provider",
            label: "Provider",
            cell: (row) => providerLabel(row.provider),
          },
          {
            key: "context",
            label: "Context / output",
            cell: (row) =>
              `${tokens(row.contextWindow)} / ${tokens(row.maxOutputTokens)}`,
          },
          {
            key: "price",
            label: "Price in / out",
            hint: () => "US dollars per million tokens",
            cell: (row) =>
              row.inputPrice && row.outputPrice
                ? `${price(row.inputPrice)} / ${price(row.outputPrice)}`
                : "No price",
          },
          {
            key: "agents",
            label: "Used by",
            hint: (row) =>
              row.agents.length > 1
                ? row.agents.map((a) => a.name).join(", ")
                : undefined,
            cell: (row) =>
              row.agents.length === 0 ? (
                <None />
              ) : row.agents.length === 1 ? (
                <Link
                  href={`${agentsBase}/${row.agents[0].id}`}
                  className="hover:text-violet-600 hover:underline dark:hover:text-violet-400"
                >
                  {row.agents[0].name}
                </Link>
              ) : (
                plural(row.agents.length, "agent", "agents")
              ),
          },
          {
            key: "today",
            label: "Cost today",
            right: true,
            cell: (row) => usd(row.costToday),
          },
          {
            key: "month",
            label: "This month",
            right: true,
            hint: (row) => plural(row.callsMonth, "call", "calls"),
            cell: (row) => usd(row.costMonth),
          },
          {
            key: "status",
            label: "Status",
            cell: (row) => (
              <Pill
                tone={STATUS[row.status].tone}
                hint={STATUS[row.status].hint}
              >
                {STATUS[row.status].label}
              </Pill>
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
