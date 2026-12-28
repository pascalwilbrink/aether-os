import { Suspense } from "react";

import { TranscriptView } from "@/app/components/meetings/transcript-view";
import { requireOrganization } from "@/lib/auth/current";
import { afterOf, transcriptPath } from "@/lib/meeting-media";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/meetings/[meetingId]/transcripts/[transcriptId]">;

/** A project meeting's transcript: its speakers, who each is, and what was said. */
export default function TranscriptPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Page {...props} />
    </Suspense>
  );
}

async function Page({ params, searchParams }: Props) {
  const { organizationId, projectId, meetingId, transcriptId } = await params;
  const scope = { organizationId, projectId };
  const session = await requireOrganization(
    organizationId,
    transcriptPath({ ...scope, id: meetingId }, transcriptId),
  );
  return (
    <TranscriptView
      token={session.accessToken}
      scope={scope}
      meetingId={meetingId}
      transcriptId={transcriptId}
      after={afterOf((await searchParams).after)}
    />
  );
}
