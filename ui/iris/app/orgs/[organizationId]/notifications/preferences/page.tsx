import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { getNotificationPreferences } from "@/lib/api/kerykes";
import { requireOrganization } from "@/lib/auth/current";

import { PreferencesForm } from "./preferences-form";

type Props = PageProps<"/orgs/[organizationId]/notifications/preferences">;

/**
 * The signed-in person's notification preferences in this organization
 * (Kerykes, docs/notifications.md, Preferences): how each kind is emailed
 * and pushed to their phones (docs/push.md), and the daily digest. The inbox always has everything.
 */
export default function PreferencesPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Preferences {...props} />
    </Suspense>
  );
}

async function Preferences({ params }: Props) {
  const { organizationId } = await params;
  const inbox = `/orgs/${organizationId}/notifications`;
  const session = await requireOrganization(
    organizationId,
    `${inbox}/preferences`,
  );
  const preferences = await getNotificationPreferences(
    session.accessToken,
    organizationId,
  ).catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });
  const timeZones = Intl.supportedValuesOf("timeZone");
  if (preferences && !timeZones.includes(preferences.timeZone)) {
    timeZones.unshift(preferences.timeZone);
  }
  if (!timeZones.includes("UTC")) timeZones.unshift("UTC");

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href={inbox} className="underline">
            ← Inbox
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Notification preferences</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Which notifications you get by email in this organization, and when,
          and which are pushed to the phones where you use the Aether-os app.
          Your inbox always shows everything that concerns you.
        </p>
      </div>
      {preferences ? (
        <PreferencesForm
          organizationId={organizationId}
          preferences={preferences}
          timeZones={timeZones}
        />
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Notifications are unavailable right now.
        </p>
      )}
    </div>
  );
}
