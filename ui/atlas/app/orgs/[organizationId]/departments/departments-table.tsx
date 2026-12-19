"use client";

import { useState } from "react";

import {
  BuildingIcon,
  DataTable,
  FilterSelect,
  IconTile,
  ListToolbar,
  NameCell,
  pageOf,
  Pager,
  plural,
  SearchField,
  StatusBadge,
  tintOf,
} from "@aether-os/harmonia";

import {
  filterDepartments,
  type DepartmentRow,
  type StatusFilter,
} from "@/lib/departments";

const PAGE_SIZE = 10;

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All statuses" },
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

  const matching = filterDepartments(rows, query, status);
  const shown = pageOf(matching, page, PAGE_SIZE);

  return (
    <div className="space-y-4">
      <ListToolbar count={plural(matching.length, "department", "departments")}>
        <SearchField
          label="Search departments"
          placeholder="Search departments…"
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(0);
          }}
        />
        <FilterSelect
          label="Status"
          value={status}
          onChange={(value) => {
            setStatus(value as StatusFilter);
            setPage(0);
          }}
          options={FILTERS}
        />
      </ListToolbar>

      <DataTable
        minWidth={720}
        rows={shown.items}
        rowKey={(row) => row.id}
        empty={
          rows.length === 0
            ? "No departments yet. Create the first one."
            : "No departments match."
        }
        columns={[
          {
            key: "department",
            label: "Department",
            cell: (row) => (
              <NameCell
                name={row.name}
                detail={row.description || row.slug}
                icon={<IconTile Icon={BuildingIcon} tint={tintOf(row.id)} />}
                href={`${base}/${row.id}`}
              />
            ),
          },
          {
            key: "teams",
            label: "Teams",
            cell: (row) => plural(row.teams, "team", "teams"),
          },
          {
            key: "people",
            label: "People",
            right: true,
            cell: (row) => row.people,
          },
          {
            key: "projects",
            label: "Projects",
            right: true,
            cell: (row) => row.projects,
          },
          {
            key: "status",
            label: "Status",
            cell: (row) => <StatusBadge status={row.status} />,
          },
        ]}
        footer={
          <Pager shown={shown} total={matching.length} onPage={setPage} />
        }
      />
    </div>
  );
}
