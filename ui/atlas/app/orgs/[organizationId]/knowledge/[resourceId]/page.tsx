import Link from "next/link";
import { Suspense } from "react";

import { ArrowUpRightIcon, BookIcon } from "@aether-os/design";

import {
  getKnowledgeResource,
  listKnowledgeAudit,
  listKnowledgeCategories,
  listKnowledgeVersions,
} from "@/lib/api/episteme";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import {
  actorLabel,
  attentionOf,
  auditSentence,
  indexingOf,
  knowledgeTypeLabel,
  ownerOf,
  RESOURCE_TABS,
  resourceStatus,
  STEWARD_ROLES,
  stewardRoleLabel,
  versionState,
} from "@/lib/governance";
import { loadKnowledgeDirectory } from "@/lib/knowledge-directory";
import { tabFrom, tintOf } from "@/lib/lists";
import { orgPath, orNotFound } from "@/lib/pages";

import { Chip } from "../../../../components/chip";
import {
  BackLink,
  DetailHeader,
  DetailSkeleton,
  Empty,
  Facts,
  Panel,
  shortDate,
  Tabs,
} from "../../../../components/detail";
import { reindexResourceAction } from "../actions";
import { ReindexButton } from "../reindex-button";
import { archiveAction, setScopesAction, setStewardsAction } from "./actions";
import { ArchiveForm, ScopesForm, StewardsForm } from "./governance-forms";

type Props = PageProps<"/orgs/[organizationId]/knowledge/[resourceId]">;

/**
 * One governed resource: its state, whether it can be found, and what needs
 * attention; then tabs (`?tab=`): its stewards and where it applies (both
 * changed here), its versions, and its record. Its content, drafts, reviews
 * and publishing are in Iris.
 */
export default function ResourcePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the resource" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, resourceId } = await params;
  const tab = tabFrom(RESOURCE_TABS, (await searchParams).tab);
  const base = orgPath(organizationId, `/knowledge/${resourceId}`);
  const { accessToken: token } = await requireAdmin(organizationId, base);
  const resource = await orNotFound(
    getKnowledgeResource(token, organizationId, resourceId),
  );
  const [directory, versions, audit, categories] = await Promise.all([
    loadKnowledgeDirectory(token, organizationId),
    tab === "versions" || tab === "record"
      ? listKnowledgeVersions(token, organizationId, resourceId)
      : Promise.resolve([]),
    tab === "record"
      ? listKnowledgeAudit(token, organizationId, resourceId)
      : Promise.resolve([]),
    resource.categoryId
      ? listKnowledgeCategories(token, organizationId)
      : Promise.resolve([]),
  ]);
  const categoryName = new Map(
    categories.map((category) => [category.id, category.name]),
  );
  const now = new Date();
  const archived = resource.status === "archived";
  const status = resourceStatus(resource.status);
  const indexing = indexingOf(resource.publishedVersion);
  const attention = attentionOf(resource, now);
  const open = resource.openVersion;
  const iris = `${config.irisUrl}/orgs/${organizationId}/knowledge/${resourceId}`;
  const versionNumber = new Map(versions.map((v) => [v.id, v.number]));

  return (
    <div className="space-y-8">
      <BackLink
        href={orgPath(organizationId, "/knowledge")}
        label="Knowledge resources"
      />

      <DetailHeader
        Icon={BookIcon}
        tint={tintOf(resource.id)}
        name={resource.title}
        status="active"
        badge={<Chip classes={status.classes}>{status.label}</Chip>}
        description={resource.description ?? ""}
        meta={[
          knowledgeTypeLabel(resource.knowledgeType),
          directory.ownerName(ownerOf(resource)),
          "Governed in Episteme",
        ]}
        action={
          <a
            href={iris}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 px-4 py-2.5 text-sm font-medium hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
          >
            Content and reviews in Iris
            <ArrowUpRightIcon width={16} height={16} />
          </a>
        }
      />

      {attention.length > 0 ? (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="font-medium">Needs attention</p>
          <ul className="mt-1 list-disc pl-5">
            {attention.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <Tabs
        label="Resource sections"
        tabs={RESOURCE_TABS}
        current={tab}
        base={base}
      />

      {tab === "overview" ? (
        <>
          <Panel title="State">
            <div className="px-6 pb-2">
              <Facts
                facts={[
                  [
                    "Status",
                    <Chip key="s" classes={status.classes}>
                      {status.label}
                    </Chip>,
                  ],
                  [
                    "Published version",
                    resource.publishedVersion
                      ? `Version ${resource.publishedVersion.number}${resource.publishedAt ? `, ${shortDate(resource.publishedAt)}` : ""}`
                      : "None yet",
                  ],
                  [
                    "Findable by agents and people",
                    indexing ? (
                      <span key="i" title={indexing.error}>
                        <Chip classes={indexing.classes}>{indexing.label}</Chip>
                        {resource.publishedVersion?.indexing?.chunkCount
                          ? ` ${resource.publishedVersion.indexing.chunkCount} passages`
                          : ""}
                      </span>
                    ) : (
                      "Not until it's published"
                    ),
                  ],
                  [
                    "Open version",
                    open
                      ? `Version ${open.number}: ${versionState(open.state).label.toLowerCase()}${open.submittedAt ? ` since ${shortDate(open.submittedAt)}` : ""}`
                      : "None",
                  ],
                  [
                    "Owners",
                    resource.stewards
                      .filter((s) => s.role === "owner")
                      .map((s) => directory.personName(s.personId))
                      .join(", ") || "Nobody",
                  ],
                  [
                    "Applies to",
                    resource.scopes
                      .map((s) => directory.scopeName(s))
                      .join(", ") || "Wherever its owner is",
                  ],
                  [
                    "Review",
                    resource.reviewIntervalDays
                      ? `Every ${resource.reviewIntervalDays} days${resource.reviewDueAt ? `, next due ${shortDate(resource.reviewDueAt)}` : ""}`
                      : "No schedule",
                  ],
                  [
                    resource.status === "expired" ? "Expired" : "Expires",
                    resource.expiresAt
                      ? shortDate(resource.expiresAt)
                      : "Never",
                  ],
                  ...(resource.supersededBy
                    ? [
                        [
                          "Replaced by",
                          <Link
                            key="r"
                            href={`/orgs/${organizationId}/knowledge/${resource.supersededBy}`}
                            className="underline"
                          >
                            Its replacement
                          </Link>,
                        ] as [string, React.ReactNode],
                      ]
                    : []),
                  [
                    "Category",
                    resource.categoryId
                      ? (categoryName.get(resource.categoryId) ??
                        "A deleted category")
                      : "None",
                  ],
                  ["Tags", resource.tags.join(", ") || "None"],
                  [
                    "Created",
                    `${shortDate(resource.createdAt)} by ${actorLabel(resource.createdBy, directory.userName)}`,
                  ],
                  ["Last changed", shortDate(resource.updatedAt)],
                ]}
              />
            </div>
          </Panel>
          {indexing?.error ? (
            <Panel
              title="Why it isn't searchable"
              description="Seshat's answer when it indexed the published version."
            >
              <pre className="mx-6 mb-6 overflow-x-auto rounded-lg bg-zinc-100 p-3 text-xs dark:bg-zinc-900">
                {indexing.error}
              </pre>
            </Panel>
          ) : null}
          {resource.publishedVersion &&
          (resource.status === "active" ||
            resource.status === "under_review") ? (
            <Panel
              title="Index it again"
              description="Asks Seshat to make the published version's passages anew, as after a failure or a change to how Seshat indexes."
            >
              <div className="px-6 pb-6">
                <ReindexButton
                  action={reindexResourceAction.bind(
                    null,
                    organizationId,
                    resourceId,
                    resource.version,
                  )}
                  label="Index it again"
                />
              </div>
            </Panel>
          ) : null}
          {archived ? null : (
            <Panel
              title="Archive"
              description="An archived resource is no longer authoritative: its knowledge is retired in Seshat, so agents and people stop finding it. Its versions and record stay."
            >
              <div className="px-6 pb-6">
                <ArchiveForm
                  action={archiveAction.bind(
                    null,
                    organizationId,
                    resourceId,
                    resource.version,
                  )}
                  title={resource.title}
                />
              </div>
            </Panel>
          )}
        </>
      ) : null}

      {tab === "stewards" ? (
        <Panel
          title={`Stewards (${resource.stewards.length})`}
          description="Owners answer for it (at least one); maintainers edit its drafts; reviewers are asked to review; approvers approve versions (without any, the organization's owners and admins do)."
        >
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {[...resource.stewards]
              .sort(
                (a, b) =>
                  STEWARD_ROLES.findIndex((r) => r.value === a.role) -
                  STEWARD_ROLES.findIndex((r) => r.value === b.role),
              )
              .map((steward) => (
                <li
                  key={`${steward.role}:${steward.personId}`}
                  className="flex items-center justify-between px-6 py-3 text-sm"
                >
                  <Link
                    href={orgPath(
                      organizationId,
                      `/people/${steward.personId}`,
                    )}
                    className="font-medium hover:underline"
                  >
                    {directory.personName(steward.personId)}
                  </Link>
                  <span className="text-zinc-500">
                    {stewardRoleLabel(steward.role)}
                  </span>
                </li>
              ))}
          </ul>
          {archived ? null : (
            <div className="border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
              <p className="mb-3 text-sm font-medium">Change the stewards</p>
              <StewardsForm
                key={resource.version}
                action={setStewardsAction.bind(
                  null,
                  organizationId,
                  resourceId,
                  resource.version,
                )}
                persons={directory.persons}
                initial={resource.stewards}
              />
            </div>
          )}
        </Panel>
      ) : null}

      {tab === "scopes" ? (
        <Panel
          title="Where it applies"
          description="The departments, teams and projects it's for. None: wherever its owner is (the whole organization for the organization's own). Seshat shows it there."
        >
          <div className="px-6 pb-6">
            {archived ? (
              <p className="text-sm">
                {resource.scopes
                  .map((s) => directory.scopeName(s))
                  .join(", ") || "Wherever its owner is"}
              </p>
            ) : (
              <ScopesForm
                key={resource.version}
                action={setScopesAction.bind(
                  null,
                  organizationId,
                  resourceId,
                  resource.version,
                )}
                groups={[
                  {
                    label: "Departments",
                    type: "department",
                    choices: directory.departments,
                  },
                  { label: "Teams", type: "team", choices: directory.teams },
                  {
                    label: "Projects",
                    type: "project",
                    choices: directory.projects,
                  },
                ]}
                checked={resource.scopes.map((s) => `${s.type}:${s.id}`)}
              />
            )}
          </div>
        </Panel>
      ) : null}

      {tab === "versions" ? (
        <Panel
          title={`Versions (${versions.length})`}
          description="Newest first. Their content and differences are in Iris."
        >
          {versions.length === 0 ? (
            <Empty>No versions.</Empty>
          ) : (
            <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {versions.map((version) => {
                const state = versionState(version.state);
                const searchable = version.indexing
                  ? indexingOf(version)
                  : null;
                return (
                  <li key={version.id} className="px-6 py-3.5 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      <a
                        href={`${iris}/versions/${version.id}`}
                        className="font-medium hover:underline"
                      >
                        Version {version.number}
                      </a>
                      <Chip classes={state.classes}>{state.label}</Chip>
                      {searchable && version.state === "published" ? (
                        <Chip classes={searchable.classes}>
                          {searchable.label}
                        </Chip>
                      ) : null}
                    </p>
                    <p className="mt-1 text-zinc-500">
                      {version.changeSummary
                        ? `${version.changeSummary} · `
                        : ""}
                      by {actorLabel(version.authoredBy, directory.userName)},{" "}
                      {shortDate(version.createdAt)}
                      {version.publishedAt
                        ? ` · published ${shortDate(version.publishedAt)}`
                        : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      ) : null}

      {tab === "record" ? (
        <Panel
          title="Record"
          description="Every change to it and its versions, newest first, as Episteme wrote it."
        >
          {audit.length === 0 ? (
            <Empty>Nothing recorded.</Empty>
          ) : (
            <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {audit.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap justify-between gap-3 px-6 py-3 text-sm"
                >
                  <span>
                    {auditSentence(entry, directory.userName, (id) =>
                      versionNumber.get(id),
                    )}
                  </span>
                  <time dateTime={entry.occurredAt} className="text-zinc-500">
                    {shortDate(entry.occurredAt)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}
    </div>
  );
}
