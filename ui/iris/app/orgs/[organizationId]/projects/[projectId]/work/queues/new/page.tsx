import { Suspense } from "react";

import { NewQueue } from "@/app/components/work/queue-views";
import { requireOrganization } from "@/lib/auth/current";
import { queuePath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/work/queues/new">;

/** A new queue of work. */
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
  const { accessToken } = await requireOrganization(organizationId, `${queuePath(scope)}/new`);
  return <NewQueue token={accessToken} scope={scope} />;
}
