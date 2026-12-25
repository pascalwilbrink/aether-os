import Link from "next/link";
import { Suspense } from "react";

import { inputClass, secondaryButtonClass } from "@aether-os/design";

import { listKnowledgeResources } from "@/lib/api/episteme";
import { requireOrganization } from "@/lib/auth/current";
import {
  KNOWLEDGE_TYPES,
  RESOURCE_STATUSES,
  knowledgeTypeLabel,
  ownerFilter,
  ownerOf,
  ownerValue,
  resourceStatusClasses,
  resourceStatusLabel,
  versionStateLabel,
} from "@/lib/episteme";
import { formatTime } from "@/lib/tasks";

import { loadDirectory } from "./directory";

type Props = PageProps<"/orgs/[organizationId]/knowledge">;

const one = (value: string | string[] | undefined) =>
  typeof value === "string" && value ? value : undefined;

/** The organization's governed knowledge (Episteme): policies, procedures, runbooks and the like. */
export default function KnowledgePage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Knowledge {...props} />
    </Suspense>
  );
}

async function Knowledge({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await searchParams;
  const filter = {
    knowledgeType: one(query.type),
    status: one(query.status),
    q: one(query.q),
    tag: one(query.tag),
    owner: one(query.owner),
    mine: one(query.mine) === "1",
    cursor: one(query.cursor),
  };
  const base = `/orgs/${organizationId}/knowledge`;
  const session = await requireOrganization(organizationId, base);
  const directory = await loadDirectory(session.accessToken, organizationId);
  const me = directory.personOfUser(session.sub);
  const page = await listKnowledgeResources(
    session.accessToken,
    organizationId,
    {
      knowledgeType: filter.knowledgeType,
      status: filter.status,
      q: filter.q,
      tag: filter.tag,
      cursor: filter.cursor,
      ...ownerFilter(filter.owner),
      ...(filter.mine && me ? { stewardPersonId: me } : {}),
    },
  );
  const next = new URLSearchParams(
    Object.entries(query).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" && entry[0] !== "cursor",
    ),
  );
  if (page.nextCursor) next.set("cursor", page.nextCursor);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Knowledge</h1>
          <p className="max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">
            The organization&apos;s governed knowledge: policies, procedures,
            runbooks, handbooks and more, each in reviewed versions with
            stewards who answer for it. A published version is the authoritative
            one, and people and agents find it through each project&apos;s
            knowledge search. A project&apos;s own working knowledge (decisions,
            facts, documents) is on its Knowledge tab.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href={`${base}/new`} className={secondaryButtonClass}>
            New
          </Link>
          <Link
            href={`${base}/new?kind=concept`}
            className={secondaryButtonClass}
          >
            New concept
          </Link>
          <Link
            href={`${base}/concepts/import`}
            className={secondaryButtonClass}
          >
            Import a glossary
          </Link>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-2 text-sm" role="search">
        <label>
          Title
          <input
            name="q"
            defaultValue={filter.q}
            placeholder="Search titles"
            className={`${inputClass} w-56`}
          />
        </label>
        <label>
          Kind
          <select
            name="type"
            defaultValue={filter.knowledgeType ?? ""}
            className={inputClass}
          >
            <option value="">Any</option>
            {KNOWLEDGE_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            name="status"
            defaultValue={filter.status ?? ""}
            className={inputClass}
          >
            <option value="">Any but archived</option>
            {RESOURCE_STATUSES.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Owned by
          <select
            name="owner"
            defaultValue={filter.owner ?? ""}
            className={inputClass}
          >
            <option value="">Anyone</option>
            <option value="organization">The organization</option>
            {directory.departments.map((department) => (
              <option key={department.id} value={`department:${department.id}`}>
                {department.name}
              </option>
            ))}
            {directory.projects.map((project) => (
              <option key={project.id} value={`project:${project.id}`}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        {me ? (
          <label className="flex items-center gap-2 pb-2">
            <input
              type="checkbox"
              name="mine"
              value="1"
              defaultChecked={filter.mine}
            />
            I&apos;m a steward
          </label>
        ) : null}
        {filter.tag ? (
          <input type="hidden" name="tag" value={filter.tag} />
        ) : null}
        <button type="submit" className={secondaryButtonClass}>
          Filter
        </button>
        {filter.tag ? (
          <span className="pb-2 text-zinc-600 dark:text-zinc-400">
            Tagged {filter.tag} (
            <Link href={base} className="underline">
              clear
            </Link>
            )
          </span>
        ) : null}
      </form>

      {page.items.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Nothing here
          {filter.q ||
          filter.knowledgeType ||
          filter.status ||
          filter.owner ||
          filter.mine ||
          filter.tag
            ? " matches"
            : " yet"}
          .{" "}
          <Link href={`${base}/new`} className="underline">
            Write the first
          </Link>
          .
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {page.items.map((resource) => (
            <li key={resource.id} className="space-y-1 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`${base}/${resource.id}`}
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {resource.title}
                </Link>
                <span
                  className={`rounded px-1.5 py-0.5 text-xs ${resourceStatusClasses(resource.status)}`}
                >
                  {resourceStatusLabel(resource.status)}
                </span>
                {resource.openVersion ? (
                  <span className="text-xs text-zinc-600 dark:text-zinc-400">
                    Version {resource.openVersion.number}:{" "}
                    {versionStateLabel(
                      resource.openVersion.state,
                    ).toLowerCase()}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                {knowledgeTypeLabel(resource.knowledgeType)} ·{" "}
                <Link
                  href={`${base}?owner=${ownerValue(ownerOf(resource))}`}
                  className="hover:underline"
                >
                  {directory.ownerName(ownerOf(resource))}
                </Link>
                {resource.publishedVersion
                  ? ` · version ${resource.publishedVersion.number} published ${formatTime(resource.publishedAt ?? resource.publishedVersion.publishedAt ?? resource.updatedAt)}`
                  : ""}{" "}
                · updated {formatTime(resource.updatedAt)}
              </p>
              {resource.description ? (
                <p className="text-sm text-zinc-700 dark:text-zinc-300">
                  {resource.description}
                </p>
              ) : null}
              {resource.tags.length ? (
                <p className="flex flex-wrap gap-1 text-xs">
                  {resource.tags.map((tag) => (
                    <Link
                      key={tag}
                      href={`${base}?tag=${encodeURIComponent(tag)}`}
                      className="rounded bg-zinc-100 px-1.5 py-0.5 hover:underline dark:bg-zinc-800"
                    >
                      {tag}
                    </Link>
                  ))}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {page.nextCursor ? (
        <Link href={`${base}?${next}`} className="text-sm underline">
          More
        </Link>
      ) : null}
    </div>
  );
}
