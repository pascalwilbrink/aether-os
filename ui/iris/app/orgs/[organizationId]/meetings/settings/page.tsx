import { Suspense } from "react";

import { unstable_rethrow } from "next/navigation";

import { ActionButton } from "@/app/components/action-forms";
import { disconnectRecallAction } from "@/app/components/meetings/media-actions";
import { RecallConnectionForm } from "@/app/components/meetings/media-forms";
import { MeetingSettingsForm } from "@/app/components/meetings/meeting-forms";
import { getRecallConnection } from "@/lib/api/proxenos";
import { getMeetingSettings } from "@/lib/api/synaxis";
import { requireOrganization } from "@/lib/auth/current";
import { RECALL_REGIONS } from "@/lib/meeting-media";
import { meetingSettingsPath, RETENTIONS } from "@/lib/meetings";
import { formatTime } from "@/lib/tasks";

type Props = PageProps<"/orgs/[organizationId]/meetings/settings">;

/**
 * The organization's meeting settings (Synaxis): what meetings may keep,
 * whether they may have guests, and the notes bot's name. Anyone reads
 * them; owners and admins change them (`org:meeting:settings`). Also the
 * organization's Recall.ai connection (Proxenos), which notes bots come
 * from: owners and admins connect it (`org:manage`).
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
      <Suspense fallback={<p>Loading…</p>}>
        <RecallConnection
          token={session.accessToken}
          organizationId={organizationId}
        />
      </Suspense>
    </div>
  );
}

/** The Recall.ai connection: what's connected, the webhook URL to give Recall, and the form. */
async function RecallConnection({
  token,
  organizationId,
}: {
  token: string;
  organizationId: string;
}) {
  let connection;
  try {
    connection = await getRecallConnection(token, organizationId);
  } catch (error) {
    unstable_rethrow(error);
    connection = null;
  }
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Recall.ai</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Notes bots join calls on Zoom, Google Meet and Microsoft Teams through
          the organization&apos;s own Recall.ai account. Only owners and admins
          connect it.
        </p>
      </div>
      {connection === null ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Proxenos can&apos;t be reached right now, so the connection can&apos;t
          be shown.
        </p>
      ) : (
        <>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-zinc-500">Connected</dt>
            <dd>
              {connection.connected
                ? `Yes, in ${connection.region ?? "an unknown region"}, the key ending in ${connection.keyHint ?? "…"}${connection.connectedAt ? `, since ${formatTime(connection.connectedAt)}` : ""}`
                : "No"}
            </dd>
            <dt className="text-zinc-500">Webhook URL</dt>
            <dd className="break-all font-mono text-xs">
              {connection.webhookUrl}
            </dd>
          </dl>
          <p className="text-xs text-zinc-500">
            In Recall.ai&apos;s dashboard, add the webhook URL as an endpoint
            for the bot status events, then paste its signing secret here with
            the API key.
          </p>
          <RecallConnectionForm
            organizationId={organizationId}
            version={connection.version}
            region={connection.region}
            connected={connection.connected}
            regions={RECALL_REGIONS}
          />
          {connection.connected ? (
            <ActionButton
              action={disconnectRecallAction.bind(null, { organizationId })}
              label="Disconnect Recall.ai"
              pendingLabel="Disconnecting…"
              confirmText="Disconnect Recall.ai? Bots already in calls finish, but none can be sent until it's connected again."
            />
          ) : null}
        </>
      )}
    </section>
  );
}
