import { Suspense } from "react";

import { QueueView } from "@/app/components/work/queue-views";
import { requireOrganization } from "@/lib/auth/current";
import { queuePath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work/queues/[queueId]">;

/** A queue of the organization's work outside any project. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, queueId } = await params;
  const scope = { organizationId, projectId: null };
  const session = await requireOrganization(
    organizationId,
    queuePath(scope, queueId),
  );
  return (
    <QueueView
      token={session.accessToken}
      scope={scope}
      queueId={queueId}
      crumbs={[]}
    />
  );
}
