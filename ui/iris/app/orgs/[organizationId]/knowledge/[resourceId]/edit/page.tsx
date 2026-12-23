import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { getKnowledgeResource, getKnowledgeVersion } from "@/lib/api/episteme";
import { requireOrganization } from "@/lib/auth/current";
import { STARTER_CONTENT } from "@/lib/episteme";

import { DraftForm } from "../../knowledge-forms";

type Props = PageProps<"/orgs/[organizationId]/knowledge/[resourceId]/edit">;

/** The open draft, edited in place; without one, a new draft from the published version. */
export default function EditPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Edit {...props} />
    </Suspense>
  );
}

async function Edit({ params }: Props) {
  const { organizationId, resourceId } = await params;
  const path = `/orgs/${organizationId}/knowledge/${resourceId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${path}/edit`,
  );
  const resource = await getKnowledgeResource(
    token,
    organizationId,
    resourceId,
  );
  // A version in review or approved isn't edited: it's withdrawn first.
  if (
    resource.status === "archived" ||
    (resource.openVersion && resource.openVersion.state !== "draft")
  )
    redirect(path);
  const from = resource.openVersion ?? resource.publishedVersion;
  const version = from
    ? await getKnowledgeVersion(token, organizationId, resourceId, from.id)
    : null;
  const draft = resource.openVersion;

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={path} className="underline">
            {resource.title}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">
          {draft
            ? `Edit version ${draft.number} (draft)`
            : `Version ${resource.latestVersionNumber + 1}`}
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {draft
            ? "Saving changes the draft. Submit it for review on the resource's page."
            : version
              ? `It starts from version ${version.number}, the published one. Saving makes it a draft.`
              : "Saving makes it a draft."}
        </p>
      </div>
      <DraftForm
        draft={{
          organizationId,
          resourceId,
          versionId: draft?.id,
          revision: draft?.revision,
        }}
        start={{
          content: version?.content ?? STARTER_CONTENT,
          changeSummary: draft?.changeSummary ?? "",
          ...(draft || !version ? {} : { basedOnVersionId: version.id }),
        }}
        submitLabel={draft ? "Save the draft" : "Save as a draft"}
      />
    </div>
  );
}
