import { redirect } from "next/navigation";
import { Suspense } from "react";

import { DetailSkeleton, FormPage } from "@aether-os/harmonia";

import {
  getKnowledgeResource,
  getKnowledgeVersion,
  listKnowledgeVersions,
} from "@/lib/api/episteme";
import { requireAdmin } from "@/lib/auth/current";
import { shownVersion } from "@/lib/knowledge";
import { orgPath, orNotFound } from "@/lib/pages";

import { saveDraftAction } from "../../actions";
import { DraftForm } from "./draft-form";

type Props = PageProps<"/orgs/[organizationId]/knowledge/[resourceId]/edit">;

/**
 * The resource's draft, to change; without one, a new version starting from
 * the published one (nothing is made until it's saved). A version in review
 * can't change, nor can an archived resource: back to its page.
 */
export default function EditResource({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the draft" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId, resourceId } = await params;
  const path = orgPath(organizationId, `/knowledge/${resourceId}`);
  const { accessToken: token } = await requireAdmin(
    organizationId,
    `${path}/edit`,
  );
  const resource = await orNotFound(
    getKnowledgeResource(token, organizationId, resourceId),
  );
  const open = resource.openVersion;
  if (resource.status === "archived" || open?.state === "in_review") {
    redirect(path);
  }
  const from =
    open ??
    shownVersion(
      await listKnowledgeVersions(token, organizationId, resourceId),
      undefined,
      resource,
    );
  if (!from) redirect(path);
  const version = await getKnowledgeVersion(
    token,
    organizationId,
    resourceId,
    from.id,
  );

  return (
    <FormPage
      title={open ? `Edit version ${open.number}` : "Write a new version"}
      description={
        open
          ? `${resource.title}: a draft, until it's submitted for review.`
          : `${resource.title}: starts from version ${version.number}, which stays in use until you publish the new one.`
      }
      back={{ href: path, label: resource.title }}
    >
      <DraftForm
        // Next keeps the form when the page is left: a draft that changed
        // since starts from what it says now, never from the old text.
        key={`${version.id}-${version.revision}-${open ? "edit" : "new"}`}
        action={saveDraftAction.bind(
          null,
          organizationId,
          resourceId,
          open
            ? { draft: version.id, revision: version.revision }
            : { basedOnVersionId: version.id },
        )}
        content={version.content}
        changeSummary={open ? (version.changeSummary ?? "") : ""}
      />
    </FormPage>
  );
}
