import { Suspense } from "react";

import { WorkItemView } from "@/app/components/work/work-item-view";
import { requireOrganization } from "@/lib/auth/current";
import { workPath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work/[workItemId]">;

/** A work item outside any project (a project's opens on the project's page). */
export default function OrganizationWorkItemPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Page {...props} />
    </Suspense>
  );
}

async function Page({ params }: Props) {
  const { organizationId, workItemId } = await params;
  const scope = { organizationId, projectId: null };
  const session = await requireOrganization(
    organizationId,
    `${workPath(scope)}/${workItemId}`,
  );
  return (
    <WorkItemView
      token={session.accessToken}
      scope={scope}
      workItemId={workItemId}
      viewer={session.sub}
      crumbs={[]}
    />
  );
}
