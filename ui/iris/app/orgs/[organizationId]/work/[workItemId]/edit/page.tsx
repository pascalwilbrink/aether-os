import { Suspense } from "react";

import { WorkItemEdit } from "@/app/components/work/work-item-edit";
import { requireOrganization } from "@/lib/auth/current";
import { workPath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work/[workItemId]/edit">;

/** Changing a work item outside any project. */
export default function EditOrganizationWorkItemPage(props: Props) {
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
    `${workPath(scope)}/${workItemId}/edit`,
  );
  return (
    <WorkItemEdit
      token={session.accessToken}
      scope={scope}
      workItemId={workItemId}
      crumbs={[]}
    />
  );
}
