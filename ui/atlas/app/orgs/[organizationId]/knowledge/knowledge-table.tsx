"use client";

import { useState } from "react";

import {
  BookIcon,
  DataTable,
  FilterSelect,
  IconTile,
  ListToolbar,
  NameCell,
  None,
  pageOf,
  Pager,
  Pill,
  SearchField,
  shortDate,
  tintOf,
} from "@aether-os/harmonia";

import {
  filterKnowledge,
  KNOWLEDGE_TYPES,
  RESOURCE_STATUS,
  typeLabel,
  VERSION_STATE,
  type KnowledgeFilter,
  type KnowledgeRow,
  type KnowledgeStatusFilter,
} from "@/lib/knowledge";

const STATUSES: { value: KnowledgeStatusFilter; label: string }[] = [
  { value: "current", label: "All but archived" },
  { value: "published", label: "Published" },
  { value: "draft", label: "With a draft" },
  { value: "in_review", label: "In review" },
  { value: "archived", label: "Archived" },
];

const PAGE_SIZE = 10;

/** The resources: searched, filtered and paged in the browser. */
export function KnowledgeTable({
  rows,
  base,
}: {
  rows: KnowledgeRow[];
  base: string;
}) {
  const [filter, setFilter] = useState<KnowledgeFilter>({
    query: "",
    type: "all",
    status: "current",
  });
  const [page, setPage] = useState(0);
  const change = (next: Partial<KnowledgeFilter>) => {
    setFilter({ ...filter, ...next });
    setPage(0);
  };
  const matching = filterKnowledge(rows, filter);
  const shown = pageOf(matching, page, PAGE_SIZE);

  return (
    <div className="space-y-4">
      <ListToolbar count={`${matching.length} of ${rows.length}`}>
        <SearchField
          label="Search knowledge"
          placeholder="Search titles, tags, owners…"
          value={filter.query}
          onChange={(query) => change({ query })}
        />
        <FilterSelect
          label="Kind"
          value={filter.type}
          onChange={(type) => change({ type: type as KnowledgeFilter["type"] })}
          options={[{ value: "all", label: "All kinds" }, ...KNOWLEDGE_TYPES]}
        />
        <FilterSelect
          label="Status"
          value={filter.status}
          onChange={(status) =>
            change({ status: status as KnowledgeStatusFilter })
          }
          options={STATUSES}
        />
      </ListToolbar>
      <DataTable
        minWidth={820}
        rows={shown.items}
        rowKey={(row) => row.id}
        empty={
          rows.length === 0
            ? "No knowledge yet. Write the first policy or procedure."
            : "Nothing matches."
        }
        columns={[
          {
            key: "resource",
            label: "Resource",
            cell: (row) => (
              <NameCell
                name={row.title}
                detail={typeLabel(row.type)}
                icon={<IconTile Icon={BookIcon} tint={tintOf(row.id)} />}
                href={`${base}/${row.id}`}
              />
            ),
          },
          { key: "ownedBy", label: "Belongs to", cell: (row) => row.ownedBy },
          {
            key: "owners",
            label: "Answers for it",
            cell: (row) => row.owners.join(", ") || <None />,
          },
          {
            key: "status",
            label: "Status",
            cell: (row) => {
              const status = RESOURCE_STATUS[row.status];
              return (
                <span className="flex flex-wrap gap-1.5">
                  <Pill tone={status.tone} hint={status.hint}>
                    {status.label}
                  </Pill>
                  {row.open ? (
                    <Pill
                      tone={VERSION_STATE[row.open.state].tone}
                      hint="The version being written or reviewed"
                    >
                      v{row.open.number}{" "}
                      {VERSION_STATE[row.open.state].label.toLowerCase()}
                    </Pill>
                  ) : null}
                </span>
              );
            },
          },
          {
            key: "updated",
            label: "Updated",
            nowrap: true,
            cell: (row) => shortDate(row.updatedAt),
          },
        ]}
        footer={
          <Pager shown={shown} total={matching.length} onPage={setPage} />
        }
      />
    </div>
  );
}
