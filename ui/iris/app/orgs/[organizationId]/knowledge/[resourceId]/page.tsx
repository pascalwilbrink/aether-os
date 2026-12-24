import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { secondaryButtonClass } from "@aether-os/design";

import { ActionButton } from "@/app/components/action-forms";
import { ApiError } from "@/lib/api/http";
import {
  getConcept,
  getKnowledgeResource,
  getKnowledgeVersion,
  listKnowledgeReviews,
  listKnowledgeVersions,
} from "@/lib/api/episteme";
import { requireOrganization } from "@/lib/auth/current";
import {
  knowledgeTypeLabel,
  ownerOf,
  resourceStatusClasses,
  resourceStatusLabel,
  stewardRoleLabel,
  versionActions,
  versionStateClasses,
  versionStateLabel,
} from "@/lib/episteme";
import { formatTime } from "@/lib/tasks";

import { restoreVersionAction } from "../actions";
import { loadDirectory } from "../directory";
import {
  DecideForm,
  PublishForm,
  SubmitForm,
  WithdrawForm,
} from "../knowledge-forms";
import { ConceptView } from "./concept-view";
import { Reviews } from "./reviews";

type Props = PageProps<"/orgs/[organizationId]/knowledge/[resourceId]">;

/** A governed resource: its published content, the version being worked on, and its versions. */
export default function ResourcePage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Resource {...props} />
    </Suspense>
  );
}

async function Resource({ params }: Props) {
  const { organizationId, resourceId } = await params;
  const base = `/orgs/${organizationId}/knowledge`;
  const path = `${base}/${resourceId}`;
  const session = await requireOrganization(organizationId, path);
  const token = session.accessToken;
  let resource;
  try {
    resource = await getKnowledgeResource(token, organizationId, resourceId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const isConcept = resource.knowledgeType === "concept";
  const [directory, versions, published, open, reviews, concept] =
    await Promise.all([
      loadDirectory(token, organizationId),
      listKnowledgeVersions(token, organizationId, resourceId),
      resource.publishedVersion
        ? getKnowledgeVersion(
            token,
            organizationId,
            resourceId,
            resource.publishedVersion.id,
          )
        : null,
      resource.openVersion
        ? getKnowledgeVersion(
            token,
            organizationId,
            resourceId,
            resource.openVersion.id,
          )
        : null,
      resource.openVersion
        ? listKnowledgeReviews(
            token,
            organizationId,
            resourceId,
            resource.openVersion.id,
          )
        : null,
      // A published concept's neighbours; without them when Episteme can't say.
      isConcept && resource.publishedVersion
        ? getConcept(token, organizationId, resourceId).catch(() => null)
        : null,
    ]);
  const ref = (versionId: string, revision?: number) => ({
    organizationId,
    resourceId,
    versionId,
    revision,
  });
  const owner = ownerOf(resource);
  const openActions = open ? versionActions(open.state, resource) : [];

  return (
    <div className="max-w-4xl space-y-8">
      <div className="space-y-2">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={base} className="underline">
            Knowledge
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{resource.title}</h1>
          <span
            className={`rounded px-1.5 py-0.5 text-xs ${resourceStatusClasses(resource.status)}`}
          >
            {resourceStatusLabel(resource.status)}
          </span>
        </div>
        {resource.description ? (
          <p className="text-zinc-700 dark:text-zinc-300">
            {resource.description}
          </p>
        ) : null}
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
          <dt className="text-zinc-500">Kind</dt>
          <dd>{knowledgeTypeLabel(resource.knowledgeType)}</dd>
          <dt className="text-zinc-500">Owned by</dt>
          <dd>{directory.ownerName(owner)}</dd>
          <dt className="text-zinc-500">Applies to</dt>
          <dd>
            {resource.scopes.length
              ? resource.scopes.map(directory.scopeName).join(", ")
              : owner.kind === "organization"
                ? "The whole organization"
                : `All of ${directory.ownerName(owner)}`}
          </dd>
          <dt className="text-zinc-500">Stewards</dt>
          <dd>
            {resource.stewards
              .map(
                (steward) =>
                  `${directory.personName(steward.personId)} (${stewardRoleLabel(steward.role).toLowerCase()})`,
              )
              .join(", ")}
          </dd>
          {resource.tags.length ? (
            <>
              <dt className="text-zinc-500">Tags</dt>
              <dd className="flex flex-wrap gap-1">
                {resource.tags.map((tag) => (
                  <Link
                    key={tag}
                    href={`${base}?tag=${encodeURIComponent(tag)}`}
                    className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs hover:underline dark:bg-zinc-800"
                  >
                    {tag}
                  </Link>
                ))}
              </dd>
            </>
          ) : null}
          <dt className="text-zinc-500">Created</dt>
          <dd>
            {formatTime(resource.createdAt)} by{" "}
            {directory.userName(resource.createdBy.sub) ??
              (resource.createdBy.agentId ? "an agent" : "someone")}
          </dd>
          {resource.archivedAt ? (
            <>
              <dt className="text-zinc-500">Archived</dt>
              <dd>{formatTime(resource.archivedAt)}</dd>
            </>
          ) : null}
        </dl>
        <p className="flex flex-wrap gap-2 pt-2 text-sm">
          {resource.status !== "archived" && !resource.openVersion ? (
            <Link href={`${path}/edit`} className={secondaryButtonClass}>
              Write a new version
            </Link>
          ) : null}
          <Link href={`${path}/settings`} className={secondaryButtonClass}>
            Stewards and settings
          </Link>
        </p>
      </div>

      {open ? (
        <section className="space-y-3 rounded-md border border-sky-200 p-4 dark:border-sky-900">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">
              <Link
                href={`${path}/versions/${open.id}`}
                className="hover:underline"
              >
                Version {open.number}
              </Link>
            </h2>
            <span
              className={`rounded px-1.5 py-0.5 text-xs ${versionStateClasses(open.state)}`}
            >
              {versionStateLabel(open.state)}
            </span>
            <span className="text-xs text-zinc-600 dark:text-zinc-400">
              by{" "}
              {directory.userName(open.authoredBy.sub) ??
                (open.authoredBy.agentId ? "an agent" : "someone")}
              , {formatTime(open.updatedAt)}
            </span>
          </div>
          {open.changeSummary ? (
            <p className="text-sm">{open.changeSummary}</p>
          ) : null}
          {open.fields ? (
            <ConceptView fields={open.fields} base={base} />
          ) : null}
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {open.state === "draft"
              ? "A draft: its author or the stewards (owners, maintainers) edit it and submit it for review."
              : open.state === "in_review"
                ? "Waiting for an approver's decision. Its author can withdraw it to change it."
                : "Approved: an approver or the organization's owners and admins publish it, and it replaces the published version."}{" "}
            <Link href={`${path}/versions/${open.id}`} className="underline">
              Read it
              {resource.publishedVersion ? " and what changed" : ""}
            </Link>
            .
          </p>
          {openActions.includes("edit") ? (
            <p>
              <Link href={`${path}/edit`} className={secondaryButtonClass}>
                Edit the draft
              </Link>
            </p>
          ) : null}
          {openActions.includes("submit") ? (
            <SubmitForm version={ref(open.id, open.revision)} />
          ) : null}
          {openActions.includes("decide") ? (
            <DecideForm version={ref(open.id, open.revision)} />
          ) : null}
          {openActions.includes("withdraw") ? (
            <WithdrawForm version={ref(open.id)} />
          ) : null}
          {openActions.includes("publish") ? (
            <PublishForm version={ref(open.id)} />
          ) : null}
          {reviews?.items.length ? (
            <details>
              <summary className="cursor-pointer text-sm">
                Reviews ({reviews.items.length})
              </summary>
              <div className="pt-2">
                <Reviews
                  reviews={reviews.items}
                  personName={directory.personName}
                  userName={directory.userName}
                />
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-medium">
          {published ? `Published: version ${published.number}` : "Published"}
        </h2>
        {published ? (
          <>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {published.publishedAt
                ? `Published ${formatTime(published.publishedAt)}. `
                : ""}
              {published.indexing
                ? published.indexing.status === "indexed"
                  ? "Searchable in Seshat."
                  : published.indexing.status === "failed"
                    ? `Seshat couldn't index it: ${published.indexing.error ?? "no reason given"}.`
                    : "Being indexed in Seshat."
                : ""}
            </p>
            {published.fields ? (
              <ConceptView
                fields={published.fields}
                neighbours={concept}
                base={base}
              />
            ) : null}
            {published.content.trim() || !published.fields ? (
              <article className="whitespace-pre-wrap rounded-md border border-zinc-200 p-4 text-sm leading-relaxed dark:border-zinc-800">
                {published.content}
              </article>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No version is published yet.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Versions</h2>
        <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
          {versions.items.map((version) => (
            <li
              key={version.id}
              className="flex flex-wrap items-center gap-2 p-3"
            >
              <Link
                href={`${path}/versions/${version.id}`}
                className="font-medium hover:underline"
              >
                Version {version.number}
              </Link>
              <span
                className={`rounded px-1.5 py-0.5 text-xs ${versionStateClasses(version.state)}`}
              >
                {versionStateLabel(version.state)}
              </span>
              <span className="text-zinc-600 dark:text-zinc-400">
                {version.changeSummary ?? ""}
                {version.changeSummary ? " · " : ""}
                {directory.userName(version.authoredBy.sub) ??
                  (version.authoredBy.agentId ? "an agent" : "someone")}
                , {formatTime(version.createdAt)}
              </span>
              {versionActions(version.state, resource).includes("restore") ? (
                <span className="ml-auto">
                  <ActionButton
                    action={restoreVersionAction.bind(null, ref(version.id))}
                    label="Start a draft from it"
                    pendingLabel="Starting…"
                  />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <p className="text-sm">
        <Link href={`${path}/settings#record`} className="underline">
          Its record
        </Link>
      </p>
    </div>
  );
}
