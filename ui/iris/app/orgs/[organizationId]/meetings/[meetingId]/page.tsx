import { Suspense } from "react";

import { MeetingView } from "@/app/components/meetings/meeting-view";
import { requireOrganization } from "@/lib/auth/current";
import { meetingsPath } from "@/lib/meetings";

type Props = PageProps<"/orgs/[organizationId]/meetings/[meetingId]">;

/** One of the organization's own meetings, followed live. */
export default function OrganizationMeetingPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Page {...props} />
    </Suspense>
  );
}

async function Page({ params }: Props) {
  const { organizationId, meetingId } = await params;
  const scope = { organizationId, projectId: null };
  const session = await requireOrganization(
    organizationId,
    `${meetingsPath(scope)}/${meetingId}`,
  );
  return (
    <MeetingView
      token={session.accessToken}
      scope={scope}
      meetingId={meetingId}
      me={session.sub}
    />
  );
}
