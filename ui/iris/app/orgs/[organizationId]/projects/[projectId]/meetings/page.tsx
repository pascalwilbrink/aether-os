import { Suspense } from "react";

import { MeetingList } from "@/app/components/meetings/meeting-list";
import { requireOrganization } from "@/lib/auth/current";
import { isMeetingStatus, meetingsPath } from "@/lib/meetings";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/meetings">;

/** A project's meetings (Synaxis): filtered by status, and a form to schedule one. */
export default function MeetingsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Meetings {...props} />
    </Suspense>
  );
}

async function Meetings({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const query = await searchParams;
  const status = isMeetingStatus(query.status) ? query.status : undefined;
  const scope = { organizationId, projectId };
  const session = await requireOrganization(
    organizationId,
    meetingsPath(scope),
  );

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-2xl font-semibold">Meetings</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          The project&apos;s meetings: who takes part (people, guests, agents
          and a council), the agenda, and the call it happens in.
        </p>
      </div>
      <MeetingList token={session.accessToken} scope={scope} status={status} />
    </div>
  );
}
