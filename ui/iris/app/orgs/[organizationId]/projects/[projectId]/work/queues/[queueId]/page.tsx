import { Suspense } from "react";

import { QueueView } from "@/app/components/work/queue-views";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { queuePath } from "@/lib/work";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/work/queues/[queueId]">;

/** A queue of a project's work. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, projectId, queueId } = await params;
  const scope = { organizationId, projectId };
  const session = await requireOrganization(
    organizationId,
    queuePath(scope, queueId),
  );
  const project = await getProject(
    session.accessToken,
    organizationId,
    projectId,
  );
  return (
    <QueueView
      token={session.accessToken}
      scope={scope}
      queueId={queueId}
      crumbs={[
        {
          href: `/orgs/${organizationId}/projects/${projectId}`,
          label: project.name,
        },
      ]}
    />
  );
}
