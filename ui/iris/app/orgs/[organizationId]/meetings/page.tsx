import Link from "next/link";
import { Suspense } from "react";

import { MeetingList } from "@/app/components/meetings/meeting-list";
import { requireOrganization } from "@/lib/auth/current";
import {
  isMeetingStatus,
  meetingSettingsPath,
  meetingsPath,
} from "@/lib/meetings";

type Props = PageProps<"/orgs/[organizationId]/meetings">;

/**
 * The organization's own meetings (Synaxis), outside any project, perhaps
 * a department's or a team's: filtered by status, and a form to schedule one.
 */
export default function OrganizationMeetingsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Meetings {...props} />
    </Suspense>
  );
}

async function Meetings({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const query = await searchParams;
  const status = isMeetingStatus(query.status) ? query.status : undefined;
  const scope = { organizationId, projectId: null };
  const session = await requireOrganization(
    organizationId,
    meetingsPath(scope),
  );

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-2xl font-semibold">Meetings</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          The organization&apos;s meetings outside any project, such as a
          department&apos;s or a team&apos;s; a project&apos;s are on its
          Meetings tab.{" "}
          <Link
            href={meetingSettingsPath(organizationId)}
            className="underline"
          >
            Meeting settings
          </Link>
        </p>
      </div>
      <MeetingList token={session.accessToken} scope={scope} status={status} />
    </div>
  );
}
