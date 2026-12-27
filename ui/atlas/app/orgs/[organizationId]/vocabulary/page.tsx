import Link from "next/link";
import { Suspense } from "react";

import {
  AlertIcon,
  ArrowUpRightIcon,
  BookIcon,
  SearchIcon,
  TagIcon,
} from "@aether-os/design";

import {
  listConceptMisses,
  listConcepts,
  listKnowledgeResources,
  type ConceptSummary,
} from "@/lib/api/episteme";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import type { Owner } from "@/lib/governance";
import { loadKnowledgeDirectory } from "@/lib/knowledge-directory";
import { plural } from "@/lib/lists";
import { orgPath } from "@/lib/pages";
import {
  ambiguousLabels,
  conceptTrees,
  danglingBroader,
  missTotals,
  type ConceptNode,
  type OwnerKey,
} from "@/lib/vocabulary";

import { Chip } from "../../../components/chip";
import {
  DetailSkeleton,
  Empty,
  Panel,
  StatTiles,
} from "../../../components/detail";

type Props = PageProps<"/orgs/[organizationId]/vocabulary">;

/**
 * The organization's vocabulary (Episteme's concepts,
 * `../../episteme/CLAUDE.md`, Concepts): published concepts by owner and
 * hierarchy, what needs attention (labels naming several concepts, broader
 * concepts gone, terms agents looked up without a match), and the SKOS
 * export. Concepts are written, reviewed and imported in Iris.
 */
export default function VocabularyPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the vocabulary" />}>
      <Content params={params} />
    </Suspense>
  );
}

const ownerOfKey = (key: OwnerKey): Owner => {
  const [kind, id] = key.split(":") as [string, string | undefined];
  return kind === "project" || kind === "department"
    ? { kind, id: id! }
    : { kind: "organization" };
};

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/vocabulary");
  const { accessToken: token } = await requireAdmin(organizationId, path);
  const [concepts, misses, resources, directory] = await Promise.all([
    listConcepts(token, organizationId),
    listConceptMisses(token, organizationId),
    listKnowledgeResources(token, organizationId),
    loadKnowledgeDirectory(token, organizationId),
  ]);
  const trees = conceptTrees(concepts);
  const ambiguous = ambiguousLabels(concepts);
  const dangling = danglingBroader(concepts);
  const totals = missTotals(misses);
  const drafts = resources.filter(
    (resource) =>
      resource.knowledgeType === "concept" && resource.status === "draft",
  ).length;
  const iris = `${config.irisUrl}/orgs/${organizationId}/knowledge`;
  const owners = [...trees.keys()].sort((a, b) =>
    a === "organization"
      ? -1
      : b === "organization"
        ? 1
        : directory
            .ownerName(ownerOfKey(a))
            .localeCompare(directory.ownerName(ownerOfKey(b))),
  );
  const where = (concept: ConceptSummary) =>
    directory.ownerName(
      concept.projectId
        ? { kind: "project", id: concept.projectId }
        : concept.departmentId
          ? { kind: "department", id: concept.departmentId }
          : { kind: "organization" },
    );

  const tree = (nodes: ConceptNode[], depth = 0) => (
    <ul
      className={
        depth === 0
          ? "divide-y divide-zinc-200 dark:divide-zinc-800"
          : "mt-2 space-y-2"
      }
    >
      {nodes.map(({ concept, children }) => (
        <li
          key={concept.resourceId}
          className={
            depth === 0
              ? "px-6 py-3"
              : "border-l border-zinc-200 pl-4 dark:border-zinc-800"
          }
        >
          <p className="flex flex-wrap items-baseline gap-2 text-sm">
            <Link
              href={orgPath(organizationId, `/knowledge/${concept.resourceId}`)}
              className="font-medium hover:underline"
            >
              {concept.prefLabel}
            </Link>
            {concept.altLabels.length > 0 ? (
              <span className="text-zinc-500">
                also {concept.altLabels.join(", ")}
              </span>
            ) : null}
            <span className="text-xs text-zinc-400">
              v{concept.versionNumber}
            </span>
            {concept.scopes.length > 0 ? (
              <span className="text-xs text-zinc-500">
                in{" "}
                {concept.scopes
                  .map((scope) => directory.scopeName(scope))
                  .join(", ")}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 line-clamp-2 text-sm text-zinc-600 dark:text-zinc-400">
            {concept.definition}
          </p>
          {children.length > 0 ? tree(children, depth + 1) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Vocabulary
          </h1>
          <p className="mt-2 max-w-3xl text-zinc-500">
            The organization&apos;s own terms: what each means here, as people
            reviewed and published it. Agents look them up while they work (or
            get them in their prompt, as each agent version sets). Concepts are
            written, reviewed and imported in Iris.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <a
            href={orgPath(organizationId, "/vocabulary/export?format=jsonld")}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
          >
            Export JSON-LD
          </a>
          <a
            href={orgPath(organizationId, "/vocabulary/export?format=turtle")}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
          >
            Export Turtle
          </a>
          <a
            href={`${iris}/concepts/import`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
          >
            Import in Iris
            <ArrowUpRightIcon width={14} height={14} />
          </a>
        </div>
      </header>

      <StatTiles
        stats={[
          {
            label: "Published concepts",
            value: String(concepts.length),
            Icon: BookIcon,
          },
          {
            label: "Drafts not yet published",
            value: String(drafts),
            Icon: TagIcon,
          },
          {
            label: "Labels naming several",
            value: String(ambiguous.length),
            Icon: AlertIcon,
          },
          {
            label: "Terms agents missed",
            value: String(totals.terms),
            title: `${plural(totals.lookups, "lookup", "lookups")} in the last 90 days`,
            Icon: SearchIcon,
          },
        ]}
      />

      <Panel
        title={`Terms agents looked up without a match (${misses.length})`}
        description="The last 90 days, the most asked first: the vocabulary's to-do list. A term leaves the list once a published concept has it as a label."
      >
        {misses.length === 0 ? (
          <Empty>Every term agents looked up had a concept.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {misses.map((miss) => (
              <li
                key={`${miss.label}:${miss.projectId ?? ""}`}
                className="flex flex-wrap items-center justify-between gap-4 px-6 py-3 text-sm"
              >
                <div>
                  <p className="font-medium">{miss.term}</p>
                  <p className="mt-0.5 text-zinc-500">
                    {plural(miss.count, "lookup", "lookups")} ·{" "}
                    {miss.projectId
                      ? directory.ownerName({
                          kind: "project",
                          id: miss.projectId,
                        })
                      : "outside a project"}{" "}
                    · last{" "}
                    {new Date(miss.lastSeenAt).toLocaleDateString("en-GB")}
                  </p>
                </div>
                <a
                  href={`${iris}/new?kind=concept&term=${encodeURIComponent(miss.term)}${
                    miss.projectId ? `&owner=project:${miss.projectId}` : ""
                  }`}
                  className="inline-flex items-center gap-1.5 text-violet-700 hover:underline dark:text-violet-300"
                >
                  Define it in Iris
                  <ArrowUpRightIcon width={14} height={14} />
                </a>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {ambiguous.length > 0 || dangling.length > 0 ? (
        <Panel
          title="Needs attention"
          description="Lookup returns every concept a label names, ranked by where the agent works: give each its own scopes, or tell them apart in their labels."
        >
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {ambiguous.map((entry) => (
              <li key={`label:${entry.label}`} className="px-6 py-3 text-sm">
                <p className="flex items-center gap-2">
                  <Chip classes="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    {entry.concepts.length} concepts
                  </Chip>
                  <span className="font-medium">
                    &ldquo;{entry.label}&rdquo;
                  </span>
                </p>
                <p className="mt-1 text-zinc-500">
                  {entry.concepts.map((concept, index) => (
                    <span key={concept.resourceId}>
                      {index > 0 ? "; " : ""}
                      <Link
                        href={orgPath(
                          organizationId,
                          `/knowledge/${concept.resourceId}`,
                        )}
                        className="hover:underline"
                      >
                        {concept.prefLabel}
                      </Link>{" "}
                      ({where(concept)}
                      {concept.scopes.length > 0
                        ? `, in ${concept.scopes.map((s) => directory.scopeName(s)).join(", ")}`
                        : ""}
                      )
                    </span>
                  ))}
                </p>
              </li>
            ))}
            {dangling.map((concept) => (
              <li
                key={`broader:${concept.resourceId}`}
                className="px-6 py-3 text-sm"
              >
                <Link
                  href={orgPath(
                    organizationId,
                    `/knowledge/${concept.resourceId}`,
                  )}
                  className="font-medium hover:underline"
                >
                  {concept.prefLabel}
                </Link>{" "}
                <span className="text-zinc-500">
                  names a broader concept that isn&apos;t published any more;
                  its next version should drop it.
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {owners.length === 0 ? (
        <Panel title="Concepts">
          <Empty>
            No concept is published yet. Write one, or import a glossary, in
            Iris.
          </Empty>
        </Panel>
      ) : (
        owners.map((key) => (
          <Panel
            key={key}
            title={directory.ownerName(ownerOfKey(key))}
            description="Narrower concepts under the ones they name as broader, by term."
          >
            <div className="border-t border-zinc-200 dark:border-zinc-800">
              {tree(trees.get(key)!)}
            </div>
          </Panel>
        ))
      )}
    </div>
  );
}
