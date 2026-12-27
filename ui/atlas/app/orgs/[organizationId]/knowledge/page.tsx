import Link from "next/link";
import { Suspense } from "react";

import {
  AlertIcon,
  ArrowUpRightIcon,
  BookIcon,
  CheckCircleIcon,
  ClipboardCheckIcon,
  buttonClass,
  inputClass,
} from "@aether-os/design";

import {
  listKnowledgeIndexing,
  listKnowledgeResources,
} from "@/lib/api/episteme";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import {
  attentionOf,
  breakdown,
  filterFrom,
  filterResources,
  indexingOf,
  KNOWLEDGE_TYPES,
  knowledgeTotals,
  knowledgeTypeLabel,
  ownerOf,
  RESOURCE_STATUSES,
  resourceStatus,
  versionState,
  type BreakdownRow,
} from "@/lib/governance";
import { loadKnowledgeDirectory } from "@/lib/knowledge-directory";
import { orgPath } from "@/lib/pages";

import { Chip } from "../../../components/chip";
import {
  DetailSkeleton,
  Empty,
  Panel,
  StatTiles,
} from "../../../components/detail";
import { reindexAction } from "./actions";
import { ReindexButton } from "./reindex-button";

type Props = PageProps<"/orgs/[organizationId]/knowledge">;

/**
 * The organization's governed knowledge (Episteme), as its owners and
 * admins oversee it: totals, what needs attention, how much each owner and
 * team has, and every resource, filtered (`?owner=&team=&type=&status=
 * &steward=&q=&attention=1`). Writing, reviewing and publishing are Iris's.
 */
export default function KnowledgePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the knowledge" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/knowledge");
  const { accessToken: token } = await requireAdmin(organizationId, path);
  const filter = filterFrom(await searchParams);
  const [resources, directory, failed, pending] = await Promise.all([
    listKnowledgeResources(token, organizationId, filter.status === "archived"),
    loadKnowledgeDirectory(token, organizationId),
    listKnowledgeIndexing(token, organizationId, "failed"),
    listKnowledgeIndexing(token, organizationId, "pending"),
  ]);
  const now = new Date();
  // Totals and the breakdown are over the current knowledge, whatever the filter.
  const current = filter.status === "archived" ? [] : resources;
  const totals = knowledgeTotals(current, now);
  const { owners, teams } = breakdown(current, directory, now);
  const shown = filterResources(resources, filter, now);
  const filtered = Object.values(filter).some(Boolean);
  const iris = `${config.irisUrl}/orgs/${organizationId}/knowledge`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Knowledge resources
            <span className="text-base font-normal text-zinc-500">
              {totals.resources}
            </span>
          </h1>
          <p className="mt-2 max-w-3xl text-zinc-500">
            The organization&apos;s governed knowledge (policies, procedures,
            runbooks…): who owns it, where it applies, and whether people and
            agents can find it. Writing, reviewing and publishing happen in
            Iris.
          </p>
        </div>
        <a
          href={`${iris}/new`}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-medium text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500"
        >
          New resource
          <ArrowUpRightIcon width={16} height={16} />
        </a>
      </header>

      <StatTiles
        stats={[
          {
            label: "Resources",
            value: String(totals.resources),
            Icon: BookIcon,
          },
          {
            label: "Published",
            value: String(totals.published),
            Icon: CheckCircleIcon,
          },
          {
            label: "In review",
            value: String(totals.inReview),
            Icon: ClipboardCheckIcon,
          },
          {
            label: "Need attention",
            value: String(totals.attention),
            Icon: AlertIcon,
          },
        ]}
      />

      <Panel
        title="Searchable by agents and people"
        description="Seshat indexes every published version. Ask it again after a failure, or for everything after its indexing changed."
        aside={
          <div className="flex flex-wrap gap-2">
            {failed.length > 0 ? (
              <ReindexButton
                action={reindexAction.bind(null, organizationId, "failed")}
                label="Index the failed again"
              />
            ) : null}
            <ReindexButton
              action={reindexAction.bind(null, organizationId, "all")}
              label="Index everything again"
              confirm="Ask Seshat to index every published version again (at most 1,000 at a time)? Search keeps working meanwhile."
            />
          </div>
        }
      >
        {failed.length === 0 && pending.length === 0 ? (
          <Empty>Every published version is searchable.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
            {[...failed, ...pending].map((entry) => (
              <li
                key={entry.versionId}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-6 py-3"
              >
                <Link
                  href={`${path}/${entry.resource.id}`}
                  className="font-medium hover:underline"
                >
                  {entry.resource.title}
                </Link>
                <span className="text-xs text-zinc-500">
                  version {entry.versionNumber}
                </span>
                <span
                  className={
                    entry.indexing.status === "failed"
                      ? "text-red-700 dark:text-red-300"
                      : "text-zinc-500"
                  }
                >
                  {entry.indexing.status === "failed"
                    ? `Failed: ${entry.indexing.error ?? "no reason given"}`
                    : `Waiting for Seshat since ${new Date(entry.indexing.requestedAt).toLocaleString("en-GB", { timeZone: "UTC" })} UTC`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {owners.length > 0 || teams.length > 0 ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Breakdown
            title="By owner"
            description="The organization's own, and each department's and project's."
            rows={owners}
            path={path}
          />
          <Breakdown
            title="By team"
            description="Knowledge that applies to a team (its scopes)."
            rows={teams}
            path={path}
            empty="No knowledge applies to a team in particular."
          />
        </div>
      ) : null}

      <form
        method="get"
        className="flex flex-wrap items-end gap-3"
        aria-label="Filter the knowledge"
      >
        <label className="min-w-56 flex-1 text-sm">
          Title
          <input
            name="q"
            defaultValue={filter.q}
            placeholder="Words in the title"
            className={inputClass}
          />
        </label>
        <Select
          name="owner"
          label="Owner"
          value={filter.owner}
          options={[
            { value: "organization", label: "The organization" },
            ...directory.departments.map((d) => ({
              value: `department:${d.id}`,
              label: d.name,
            })),
            ...directory.projects.map((p) => ({
              value: `project:${p.id}`,
              label: p.name,
            })),
          ]}
        />
        <Select
          name="team"
          label="Applies to team"
          value={filter.team}
          options={directory.teams.map((t) => ({ value: t.id, label: t.name }))}
        />
        <Select
          name="type"
          label="Kind"
          value={filter.type}
          options={KNOWLEDGE_TYPES.map(({ value, label }) => ({
            value,
            label,
          }))}
        />
        <Select
          name="status"
          label="Status"
          value={filter.status}
          options={RESOURCE_STATUSES.map(({ value, label }) => ({
            value,
            label,
          }))}
          anyLabel="Any but archived"
        />
        <Select
          name="steward"
          label="Steward"
          value={filter.steward}
          options={directory.persons.map((p) => ({
            value: p.id,
            label: p.name,
          }))}
        />
        <label className="flex items-center gap-2 pb-2.5 text-sm">
          <input
            type="checkbox"
            name="attention"
            value="1"
            defaultChecked={filter.attention}
          />
          Needs attention
        </label>
        <button type="submit" className={buttonClass}>
          Filter
        </button>
        {filtered ? (
          <Link
            href={path}
            className="pb-2.5 text-sm text-zinc-500 hover:underline"
          >
            Clear
          </Link>
        ) : null}
      </form>

      <Panel
        title={
          filtered
            ? `Matching (${shown.length})`
            : `All knowledge (${shown.length})`
        }
      >
        {shown.length === 0 ? (
          <Empty>
            {filtered
              ? "Nothing matches. Clear the filter to see everything."
              : "No knowledge yet. Resources are written in Iris."}
          </Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {shown.map((resource) => {
              const status = resourceStatus(resource.status);
              const indexing = indexingOf(resource.publishedVersion);
              const attention = attentionOf(resource, now);
              const stewards = resource.stewards
                .filter((s) => s.role === "owner")
                .map((s) => directory.personName(s.personId));
              return (
                <li key={resource.id} className="px-6 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`${path}/${resource.id}`}
                      className="font-medium text-zinc-900 hover:underline dark:text-zinc-100"
                    >
                      {resource.title}
                    </Link>
                    <Chip classes={status.classes}>{status.label}</Chip>
                    {resource.publishedVersion ? (
                      <span className="text-xs text-zinc-500">
                        v{resource.publishedVersion.number}
                      </span>
                    ) : null}
                    {indexing ? (
                      <Chip classes={indexing.classes}>{indexing.label}</Chip>
                    ) : null}
                    {resource.openVersion ? (
                      <Chip
                        classes={
                          versionState(resource.openVersion.state).classes
                        }
                      >
                        v{resource.openVersion.number}{" "}
                        {versionState(
                          resource.openVersion.state,
                        ).label.toLowerCase()}
                      </Chip>
                    ) : null}
                  </div>
                  <p className="mt-1 text-sm text-zinc-500">
                    {knowledgeTypeLabel(resource.knowledgeType)} ·{" "}
                    {directory.ownerName(ownerOf(resource))} · owned by{" "}
                    {stewards.join(", ") || "nobody"}
                  </p>
                  {attention.length > 0 ? (
                    <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
                      {attention.join(" · ")}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function Breakdown({
  title,
  description,
  rows,
  path,
  empty = "No knowledge yet.",
}: {
  title: string;
  description: string;
  rows: BreakdownRow[];
  path: string;
  empty?: string;
}) {
  return (
    <Panel title={title} description={description}>
      {rows.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <table className="w-full border-t border-zinc-200 text-sm dark:border-zinc-800">
          <thead className="text-left text-xs text-zinc-500">
            <tr>
              <th className="px-6 py-2 font-normal">Name</th>
              <th className="px-3 py-2 text-right font-normal">Resources</th>
              <th className="px-3 py-2 text-right font-normal">Published</th>
              <th className="px-6 py-2 text-right font-normal">Attention</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {rows.map((row) => (
              <tr key={row.key}>
                <td className="px-6 py-2.5">
                  <Link
                    href={`${path}?${new URLSearchParams(row.filter)}`}
                    className="hover:underline"
                  >
                    {row.label}
                  </Link>
                </td>
                <td className="px-3 py-2.5 text-right">{row.resources}</td>
                <td className="px-3 py-2.5 text-right">{row.published}</td>
                <td
                  className={`px-6 py-2.5 text-right ${row.attention > 0 ? "font-medium text-amber-700 dark:text-amber-300" : ""}`}
                >
                  {row.attention}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function Select({
  name,
  label,
  value,
  options,
  anyLabel = "Any",
}: {
  name: string;
  label: string;
  value?: string;
  options: { value: string; label: string }[];
  anyLabel?: string;
}) {
  return (
    <label className="text-sm">
      {label}
      <select name={name} defaultValue={value ?? ""} className={inputClass}>
        <option value="">{anyLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
