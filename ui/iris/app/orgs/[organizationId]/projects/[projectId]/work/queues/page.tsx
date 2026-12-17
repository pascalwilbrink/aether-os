import { Suspense } from "react";

import { QueueList } from "@/app/components/work/queue-views";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { queuePath } from "@/lib/work";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/work/queues">;

/** A project's queues of work. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, projectId } = await params;
  const scope = { organizationId, projectId };
  const session = await requireOrganization(organizationId, queuePath(scope));
  const project = await getProject(
    session.accessToken,
    organizationId,
    projectId,
  );
  return (
    <QueueList
      token={session.accessToken}
      scope={scope}
      crumbs={[
        {
          href: `/orgs/${organizationId}/projects/${projectId}`,
          label: project.name,
        },
      ]}
    />
  );
}
