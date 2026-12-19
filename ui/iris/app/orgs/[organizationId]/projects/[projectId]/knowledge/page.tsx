import Link from "next/link";
import { Suspense } from "react";

import {
  ActionButton,
  buttonClass,
  FilterChip,
  inputClass,
  PageHeader,
  secondaryButtonClass,
  SectionLayout,
  sideLinkClass,
} from "@aether-os/harmonia";
import { orUnavailable } from "@/lib/api/http";
import { listRepositoryLinks } from "@/lib/api/proxenos";
import {
  listKnowledgeItems,
  listKnowledgeRepositories,
  searchKnowledge,
  type KnowledgeItem,
  type KnowledgeRepository,
} from "@/lib/api/seshat";
import { requireOrganization } from "@/lib/auth/current";
import {
  isKnowledgeItemStatus,
  isKnowledgeItemType,
  knowledgeStatus,
  matchedByLabel,
  repositoryStatus,
  shortCommit,
  sourceLabel,
  TYPES,
  typeLabel,
} from "@/lib/knowledge";
import { formatTime } from "@/lib/tasks";

import {
  decideKnowledgeItemAction,
  deleteKnowledgeRepositoryAction,
  syncKnowledgeRepositoryAction,
} from "./actions";
import { RepositoryPathsForm } from "./knowledge-forms";

/** What a newly linked repository indexes (Seshat's REPOSITORY_DEFAULT_PATHS default). */
const DEFAULT_PATHS = ["docs/", "specs/", "adr/", "README.md"];

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/knowledge">;

/** A project's knowledge (Seshat): search, every item, proposals to review and repositories, in sections. */
export default function KnowledgePage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Knowledge {...props} />
    </Suspense>
  );
}

function StatusChip({ status }: { status: KnowledgeItem["status"] }) {
  const { label, classes } = knowledgeStatus(status);
  return (
    <span
      className={`ml-2 rounded-full border px-2.5 py-0.5 text-xs font-medium ${classes}`}
    >
      {label}
    </span>
  );
}

async function Knowledge({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const query = await searchParams;
  const q = typeof query.q === "string" ? query.q.trim() : "";
  const type = typeof query.type === "string" ? query.type : undefined;
  const status = typeof query.status === "string" ? query.status : undefined;
  const projectPath = `/orgs/${organizationId}/projects/${projectId}`;
  const path = `${projectPath}/knowledge`;
  const session = await requireOrganization(organizationId, path);
  const token = session.accessToken;
  const filter = {
    type: isKnowledgeItemType(type) ? type : undefined,
    status: isKnowledgeItemStatus(status) ? status : undefined,
  };
  const [items, proposals, found, links, indexed] = await Promise.all([
    orUnavailable(listKnowledgeItems(token, organizationId, projectId, filter)),
    orUnavailable(
      listKnowledgeItems(token, organizationId, projectId, {
        status: "proposed",
      }),
    ),
    q
      ? searchKnowledge(token, organizationId, projectId, {
          query: q,
          includeProposed: true,
          limit: 20,
        }).catch(() => null)
      : Promise.resolve(null),
    orUnavailable(listRepositoryLinks(token, organizationId, projectId)),
    orUnavailable(listKnowledgeRepositories(token, organizationId, projectId)),
  ]);
  // Each linked repository with how Seshat indexes it (if it does), and any
  // Seshat indexes whose link Proxenos didn't list.
  const repositories: {
    linkId: string;
    fullName: string;
    indexed: KnowledgeRepository | undefined;
  }[] = [
    ...links.items.map((link) => ({
      linkId: link.id,
      fullName: link.repository.fullName,
      indexed: indexed.items.find((entry) => entry.linkId === link.id),
    })),
    ...indexed.items
      .filter((entry) => !links.items.some((link) => link.id === entry.linkId))
      .map((entry) => ({
        linkId: entry.linkId,
        fullName: entry.fullName ?? "A repository",
        indexed: entry,
      })),
  ];
  const ref = { organizationId, projectId };
  const filterHref = (next: { type?: string; status?: string }) => {
    const search = new URLSearchParams();
    const merged = { type: filter.type, status: filter.status, ...next };
    if (merged.type) search.set("type", merged.type);
    if (merged.status) search.set("status", merged.status);
    const text = search.toString();
    return text ? `${path}?${text}` : path;
  };
  const section =
    query.tab === "proposals" || query.tab === "repositories"
      ? query.tab
      : "items";
  const sections = [
    { key: "items", label: "Everything" },
    {
      key: "proposals",
      label:
        proposals.items.length > 0
          ? `To review (${proposals.items.length})`
          : "To review",
    },
    { key: "repositories", label: "From repositories" },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="Knowledge"
        description={
          <>
            What agents know about this project: its decisions, conventions,
            facts, architecture, lessons and documents. Agents search it while
            they work and propose what they learn; a person accepts it.
          </>
        }
      >
        <Link href={`${path}/upload`} className={secondaryButtonClass}>
          Add a document
        </Link>
        <Link href={`${path}/new`} className={buttonClass}>
          Write something down
        </Link>
      </PageHeader>

      <SectionLayout
        label="Knowledge"
        nav={sections.map(({ key, label }, index) => (
          <Link
            key={key}
            href={index === 0 ? path : `${path}?tab=${key}`}
            aria-current={key === section ? "page" : undefined}
            className={sideLinkClass(key === section)}
          >
            {label}
          </Link>
        ))}
      >
        <div className="space-y-8">
          {items.unavailable ? (
            <p className="text-sm text-amber-700 dark:text-amber-300">
              Knowledge can&apos;t be shown right now (Seshat isn&apos;t
              answering).
            </p>
          ) : null}

          {section === "items" ? (
            <>
              <section className="space-y-3">
                <form action={path} className="flex flex-wrap items-end gap-2">
                  <label className="block grow text-sm">
                    Search by words and meaning
                    <input
                      name="q"
                      type="search"
                      defaultValue={q}
                      placeholder="How do we deploy?"
                      className={inputClass}
                    />
                  </label>
                  <button type="submit" className={secondaryButtonClass}>
                    Search
                  </button>
                </form>
                {q && found === null ? (
                  <p className="text-sm text-amber-700 dark:text-amber-300">
                    Search isn&apos;t available right now.
                  </p>
                ) : null}
                {found ? (
                  found.results.length === 0 ? (
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      Nothing matches “{q}”.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {found.results.map((result) => (
                        <li
                          key={result.item.id}
                          className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:bg-panel p-3 text-sm dark:border-zinc-800"
                        >
                          <Link
                            href={`${path}/${result.item.id}`}
                            className="font-medium hover:underline"
                          >
                            {result.item.title}
                          </Link>
                          <StatusChip status={result.item.status} />
                          <span className="ml-2 text-xs text-zinc-500">
                            {typeLabel(result.item.type)} · matched by{" "}
                            {matchedByLabel(result.matchedBy)}
                          </span>
                          <p className="mt-1 whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
                            {result.passage}
                          </p>
                        </li>
                      ))}
                      {found.semantic ? null : (
                        <li className="text-xs text-zinc-500">
                          Matched by words only: meaning isn&apos;t available
                          right now.
                        </li>
                      )}
                    </ul>
                  )
                ) : null}
              </section>

              <section className="space-y-3">
                <div className="flex flex-wrap gap-1">
                  <FilterChip
                    href={filterHref({ type: undefined })}
                    active={!filter.type}
                  >
                    All kinds
                  </FilterChip>
                  {TYPES.map((entry) => (
                    <FilterChip
                      key={entry.value}
                      href={filterHref({ type: entry.value })}
                      active={filter.type === entry.value}
                    >
                      {entry.label}
                    </FilterChip>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  <FilterChip
                    href={filterHref({ status: undefined })}
                    active={!filter.status}
                  >
                    Any status
                  </FilterChip>
                  {(
                    [
                      "accepted",
                      "proposed",
                      "superseded",
                      "retired",
                      "rejected",
                    ] as const
                  ).map((value) => (
                    <FilterChip
                      key={value}
                      href={filterHref({ status: value })}
                      active={filter.status === value}
                    >
                      {knowledgeStatus(value).label}
                    </FilterChip>
                  ))}
                </div>
                {items.items.length === 0 ? (
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    {filter.type || filter.status
                      ? "Nothing like that yet."
                      : "No knowledge yet: write down the first decision or convention, or add a document."}
                  </p>
                ) : (
                  <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-panel">
                    {items.items.map((item) => (
                      <li key={item.id} className="px-6 py-4">
                        <Link
                          href={`${path}/${item.id}`}
                          className="font-medium hover:underline"
                        >
                          {item.title}
                        </Link>
                        <StatusChip status={item.status} />
                        <span className="ml-2 text-xs text-zinc-500">
                          {typeLabel(item.type)} · version {item.version} ·
                          updated {formatTime(item.updatedAt)}
                          {item.tags.length > 0
                            ? ` · ${item.tags.join(", ")}`
                            : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : null}

          {section === "proposals" ? (
            proposals.items.length === 0 ? (
              <p className="text-sm text-zinc-500">Nothing to review.</p>
            ) : (
              <section className="space-y-3">
                <p className="text-sm text-zinc-500">
                  What agents and colleagues propose: agents use it once you
                  accept it.
                </p>
                <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-panel">
                  {proposals.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-6 py-4"
                    >
                      <div>
                        <Link
                          href={`${path}/${item.id}`}
                          className="font-medium hover:underline"
                        >
                          {item.title}
                        </Link>
                        <span className="ml-2 text-xs text-zinc-500">
                          {typeLabel(item.type)} · {sourceLabel(item)} ·{" "}
                          {formatTime(item.createdAt)}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <ActionButton
                          action={decideKnowledgeItemAction.bind(null, {
                            ...ref,
                            itemId: item.id,
                            decision: "accept",
                          })}
                          label="Accept"
                          pendingLabel="Accepting…"
                          variant="primary"
                        />
                        <ActionButton
                          action={decideKnowledgeItemAction.bind(null, {
                            ...ref,
                            itemId: item.id,
                            decision: "reject",
                          })}
                          label="Reject"
                          pendingLabel="Rejecting…"
                          confirm={`Reject “${item.title}”?`}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )
          ) : null}

          {section === "repositories" ? (
            <section className="space-y-3">
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Documents in the project&apos;s linked repositories (Markdown,
                text, HTML, PDF, Word) are indexed at the default branch and
                again after every push. They&apos;re read-only here: change them
                with a commit.
              </p>
              {links.unavailable || indexed.unavailable ? (
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  Repositories can&apos;t all be shown right now (
                  {links.unavailable ? "Proxenos" : "Seshat"} isn&apos;t
                  answering).
                </p>
              ) : null}
              {repositories.length === 0 ? (
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  No repositories are linked to this project.{" "}
                  <Link href={projectPath} className="underline">
                    Link one
                  </Link>{" "}
                  from the project page.
                </p>
              ) : (
                <ul className="space-y-3">
                  {repositories.map(({ linkId, fullName, indexed: entry }) => {
                    const repositoryRef = { ...ref, linkId };
                    const state = entry ? repositoryStatus(entry.status) : null;
                    return (
                      <li
                        key={linkId}
                        className="space-y-2 rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-medium">{fullName}</span>
                            {state ? (
                              <span
                                className={`ml-2 rounded-full border px-2.5 py-0.5 text-xs font-medium ${state.classes}`}
                              >
                                {state.label}
                              </span>
                            ) : (
                              <span className="ml-2 text-xs text-zinc-500">
                                not indexed
                              </span>
                            )}
                            {entry ? (
                              <span className="ml-2 text-xs text-zinc-500">
                                {entry.documentCount} document
                                {entry.documentCount === 1 ? "" : "s"}
                                {entry.skippedCount > 0
                                  ? ` · ${entry.skippedCount} other file${entry.skippedCount === 1 ? "" : "s"} skipped`
                                  : ""}
                                {entry.commit
                                  ? ` · at ${shortCommit(entry.commit)}`
                                  : ""}
                                {entry.syncedAt
                                  ? ` · read ${formatTime(entry.syncedAt)}`
                                  : ""}
                              </span>
                            ) : null}
                          </div>
                          {entry ? (
                            <div className="flex gap-2">
                              <ActionButton
                                action={syncKnowledgeRepositoryAction.bind(
                                  null,
                                  repositoryRef,
                                )}
                                label="Read again"
                                pendingLabel="Asking…"
                              />
                              <ActionButton
                                action={deleteKnowledgeRepositoryAction.bind(
                                  null,
                                  repositoryRef,
                                )}
                                label="Stop indexing"
                                pendingLabel="Stopping…"
                                confirm={`Stop indexing ${fullName}? Its documents are retired.`}
                              />
                            </div>
                          ) : null}
                        </div>
                        {entry?.error ? (
                          <p
                            className={
                              entry.status === "failed"
                                ? "text-red-700 dark:text-red-300"
                                : "text-amber-700 dark:text-amber-300"
                            }
                          >
                            {entry.error}
                          </p>
                        ) : null}
                        <details>
                          <summary className="cursor-pointer text-xs text-zinc-600 dark:text-zinc-400">
                            {entry
                              ? `Paths: ${entry.paths.join(", ")}`
                              : "Index its documents"}
                          </summary>
                          <div className="mt-2">
                            <RepositoryPathsForm
                              repository={repositoryRef}
                              paths={entry?.paths ?? DEFAULT_PATHS}
                              submitLabel={
                                entry ? "Save paths" : "Index documents"
                              }
                            />
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}
        </div>
      </SectionLayout>
    </div>
  );
}
