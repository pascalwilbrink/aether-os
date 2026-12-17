import { Suspense } from "react";

import { QueueList } from "@/app/components/work/queue-views";
import { requireOrganization } from "@/lib/auth/current";
import { queuePath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work/queues">;

/** The organization's queues of work outside any project. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId } = await params;
  const scope = { organizationId, projectId: null };
  const session = await requireOrganization(organizationId, queuePath(scope));
  return <QueueList token={session.accessToken} scope={scope} crumbs={[]} />;
}
