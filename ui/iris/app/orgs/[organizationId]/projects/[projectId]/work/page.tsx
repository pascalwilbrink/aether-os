import Link from "next/link";
import { Suspense } from "react";

import { WorkList } from "@/app/components/work/work-list";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { isWorkItemStatus, workPath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/work">;

/** A project's work items (Ergon): filtered by status, and a form for a new one. */
export default function WorkPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Work {...props} />
    </Suspense>
  );
}

async function Work({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const query = await searchParams;
  const status = isWorkItemStatus(query.status) ? query.status : undefined;
  const scope = { organizationId, projectId };
  const session = await requireOrganization(organizationId, workPath(scope));
  const project = await getProject(
    session.accessToken,
    organizationId,
    projectId,
  );

  return (
    <div className="space-y-10">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link
            href={`/orgs/${organizationId}/projects/${projectId}`}
            className="underline"
          >
            {project.name}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Work</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          What the project has to do, and who does it: a person or an agent is
          responsible for each item. An agent made responsible starts on it when
          the project has an automation for assigned work.
        </p>
      </div>
      <WorkList token={session.accessToken} scope={scope} status={status} />
    </div>
  );
}
