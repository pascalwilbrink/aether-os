import { Suspense } from "react";

import { WorkItemEdit } from "@/app/components/work/work-item-edit";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { workPath } from "@/lib/work";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/work/[workItemId]/edit">;

/** Changing a project's work item. */
export default function EditWorkItemPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Page {...props} />
    </Suspense>
  );
}

async function Page({ params }: Props) {
  const { organizationId, projectId, workItemId } = await params;
  const scope = { organizationId, projectId };
  const session = await requireOrganization(
    organizationId,
    `${workPath(scope)}/${workItemId}/edit`,
  );
  const project = await getProject(
    session.accessToken,
    organizationId,
    projectId,
  );
  return (
    <WorkItemEdit
      token={session.accessToken}
      scope={scope}
      workItemId={workItemId}
      crumbs={[
        {
          href: `/orgs/${organizationId}/projects/${projectId}`,
          label: project.name,
        },
      ]}
    />
  );
}
