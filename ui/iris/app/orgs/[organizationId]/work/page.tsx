import { Suspense } from "react";

import { WorkList } from "@/app/components/work/work-list";
import { requireOrganization } from "@/lib/auth/current";
import { isWorkItemStatus, workPath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work">;

/**
 * The organization's work outside any project (Ergon), such as a
 * department's or a team's: filtered by status, and a form for new work.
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
    <div className="space-y-10">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Work</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          The organization&apos;s work outside any project, such as a
          department&apos;s or a team&apos;s. Each project&apos;s work is on its
          own Work page.
        </p>
      </div>
      <WorkList token={session.accessToken} scope={scope} status={status} />
    </div>
  );
}
