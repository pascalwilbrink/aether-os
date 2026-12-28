import { Suspense } from "react";

import { MeetingSettingsForm } from "@/app/components/meetings/meeting-forms";
import { getMeetingSettings } from "@/lib/api/synaxis";
import { requireOrganization } from "@/lib/auth/current";
import { meetingSettingsPath, RETENTIONS } from "@/lib/meetings";

type Props = PageProps<"/orgs/[organizationId]/meetings/settings">;

/**
 * The organization's meeting settings (Synaxis): what meetings may keep,
 * whether they may have guests, and the notes bot's name. Anyone reads
 * them; owners and admins change them (`org:meeting:settings`).
 */
export default function MeetingSettingsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Settings {...props} />
    </Suspense>
  );
}

async function Settings({ params }: Props) {
  const { organizationId } = await params;
  const session = await requireOrganization(
    organizationId,
    meetingSettingsPath(organizationId),
  );
  const settings = await getMeetingSettings(
    session.accessToken,
    organizationId,
  );
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Meeting settings</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          What every meeting in the organization may keep and who may take part.
          Only owners and admins change them.
        </p>
      </div>
      <MeetingSettingsForm
        organizationId={organizationId}
        version={settings.version}
        start={settings}
        retentions={RETENTIONS}
      />
    </div>
  );
}
