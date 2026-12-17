import { Suspense } from "react";

import { WorkItemView } from "@/app/components/work/work-item-view";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { workPath } from "@/lib/work";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/work/[workItemId]">;

/** A project's work item: its brief, status and transitions, who is assigned, its parts, dependencies, tasks and record. */
export default function WorkItemPage(props: Props) {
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
    `${workPath(scope)}/${workItemId}`,
  );
  const project = await getProject(
    session.accessToken,
    organizationId,
    projectId,
  );
  return (
    <WorkItemView
      token={session.accessToken}
      scope={scope}
      workItemId={workItemId}
      viewer={session.sub}
      crumbs={[
        {
          href: `/orgs/${organizationId}/projects/${projectId}`,
          label: project.name,
        },
      ]}
    />
  );
}
