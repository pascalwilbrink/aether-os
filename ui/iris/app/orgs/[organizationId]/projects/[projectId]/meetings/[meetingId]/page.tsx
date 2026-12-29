import { Suspense } from "react";

import { MeetingView } from "@/app/components/meetings/meeting-view";
import { requireOrganization } from "@/lib/auth/current";
import { meetingsPath } from "@/lib/meetings";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/meetings/[meetingId]">;

/** A project's meeting: when and where, who takes part, its calls and agenda, followed live. */
export default function MeetingPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Page {...props} />
    </Suspense>
  );
}

async function Page({ params }: Props) {
  const { organizationId, projectId, meetingId } = await params;
  const scope = { organizationId, projectId };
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
