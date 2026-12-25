import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ApiError } from "@/lib/api/http";
import {
  diffKnowledgeVersions,
  getKnowledgeResource,
  getKnowledgeVersion,
  listKnowledgeReviews,
  listKnowledgeVersions,
} from "@/lib/api/episteme";
import { requireOrganization } from "@/lib/auth/current";
import {
  diffLines,
  versionStateClasses,
  versionStateLabel,
} from "@/lib/episteme";
import { formatTime } from "@/lib/tasks";

import { loadDirectory } from "../../../directory";
import { Attachments } from "../../attachments";
import { Reviews } from "../../reviews";

type Props =
  PageProps<"/orgs/[organizationId]/knowledge/[resourceId]/versions/[versionId]">;

const LINE_CLASSES = {
  added:
    "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  removed: "bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200",
  hunk: "text-sky-700 dark:text-sky-300",
  context: "",
};

/** One version: its content, what changed against another (`?against=`, else the one before), its reviews. */
export default function VersionPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Version {...props} />
    </Suspense>
  );
}

async function Version({ params, searchParams }: Props) {
  const { organizationId, resourceId, versionId } = await params;
  const { against } = await searchParams;
  const path = `/orgs/${organizationId}/knowledge/${resourceId}`;
  const session = await requireOrganization(
    organizationId,
    `${path}/versions/${versionId}`,
  );
  const token = session.accessToken;
  let version;
  try {
    version = await getKnowledgeVersion(
      token,
      organizationId,
      resourceId,
      versionId,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const [resource, versions, reviews, directory] = await Promise.all([
    getKnowledgeResource(token, organizationId, resourceId),
    listKnowledgeVersions(token, organizationId, resourceId),
    listKnowledgeReviews(token, organizationId, resourceId, versionId),
    loadDirectory(token, organizationId),
  ]);
  const others = versions.items.filter((entry) => entry.id !== versionId);
  const compareTo =
    others.find((entry) => entry.id === against) ??
    others.find((entry) => entry.id === version.basedOnVersionId) ??
    others.find((entry) => entry.number < version.number);
  const diff = compareTo
    ? await diffKnowledgeVersions(
        token,
        organizationId,
        resourceId,
        versionId,
        compareTo.id,
      )
    : null;

  return (
    <div className="max-w-4xl space-y-8">
      <div className="space-y-1">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={path} className="underline">
            {resource.title}
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">Version {version.number}</h1>
          <span
            className={`rounded px-1.5 py-0.5 text-xs ${versionStateClasses(version.state)}`}
          >
            {versionStateLabel(version.state)}
          </span>
        </div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          By{" "}
          {directory.userName(version.authoredBy.sub) ??
            (version.authoredBy.agentId ? "an agent" : "someone")}
          , {formatTime(version.createdAt)}
          {version.submittedAt
            ? ` · submitted ${formatTime(version.submittedAt)}`
            : ""}
          {version.approvedAt
            ? ` · approved ${formatTime(version.approvedAt)}`
            : ""}
          {version.publishedAt
            ? ` · published ${formatTime(version.publishedAt)}`
            : ""}
        </p>
        {version.changeSummary ? <p>{version.changeSummary}</p> : null}
        {version.indexing ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Seshat:{" "}
            {version.indexing.status === "indexed"
              ? `indexed (${version.indexing.chunkCount ?? 0} passages)`
              : version.indexing.status === "failed"
                ? `couldn't index it: ${version.indexing.error ?? "no reason given"}`
                : "being indexed"}
          </p>
        ) : null}
      </div>

      <section className="space-y-2">
        <h2 className="font-medium">Content</h2>
        <article className="whitespace-pre-wrap rounded-md border border-zinc-200 p-4 text-sm leading-relaxed dark:border-zinc-800">
          {version.content}
        </article>
        <Attachments
          version={{ organizationId, resourceId, versionId }}
          attachments={version.attachments}
          editable={false}
        />
      </section>

      {compareTo && diff ? (
        <section className="space-y-2">
          <h2 className="font-medium">
            What changed since version {compareTo.number}
          </h2>
          {others.length > 1 ? (
            <p className="flex flex-wrap gap-2 text-xs">
              Compare with:
              {others.map((entry) => (
                <Link
                  key={entry.id}
                  href={`${path}/versions/${versionId}?against=${entry.id}`}
                  aria-current={entry.id === compareTo.id ? "page" : undefined}
                  className={
                    entry.id === compareTo.id ? "font-medium" : "underline"
                  }
                >
                  {entry.number}
                </Link>
              ))}
            </p>
          ) : null}
          {diff.diff.trim() ? (
            <pre className="overflow-x-auto rounded-md border border-zinc-200 text-xs dark:border-zinc-800">
              {diffLines(diff.diff).map((line, index) => (
                <div key={index} className={`px-3 ${LINE_CLASSES[line.kind]}`}>
                  {line.text || " "}
                </div>
              ))}
            </pre>
          ) : (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              The content is the same.
            </p>
          )}
        </section>
      ) : null}

      {reviews.items.length ? (
        <section className="space-y-2">
          <h2 className="font-medium">Reviews</h2>
          <Reviews
            reviews={reviews.items}
            personName={directory.personName}
            userName={directory.userName}
          />
        </section>
      ) : null}
    </div>
  );
}
