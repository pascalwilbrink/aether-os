import { Suspense } from "react";

import { PageHeader } from "@aether-os/harmonia";
import { WorkActions, WorkList } from "@/app/components/work/work-list";
import { requireOrganization } from "@/lib/auth/current";
import { isWorkItemStatus, workPath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work">;

/**
 * The organization's work outside any project (Ergon), such as a
 * department's or a team's: filtered by status.
 */
export default function OrganizationWorkPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Work {...props} />
    </Suspense>
  );
}

async function Work({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await searchParams;
  const status = isWorkItemStatus(query.status) ? query.status : undefined;
  const scope = { organizationId, projectId: null };
  const session = await requireOrganization(organizationId, workPath(scope));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Work"
        description={
          <>
            The organization&apos;s work outside any project, such as a
          department&apos;s or a team&apos;s. Each project&apos;s work is on its
          own Work page.
          </>
        }
      >
        <WorkActions scope={scope} />
      </PageHeader>
      <WorkList token={session.accessToken} scope={scope} status={status} />
    </div>
  );
}
