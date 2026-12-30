"use client";

import { useActionState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";
import type { NotificationPreferences } from "@/lib/api/kerykes";
import {
  EMAIL_DELIVERIES,
  NOTIFICATION_TYPE_DESCRIPTIONS,
  PUSH_DELIVERIES,
} from "@/lib/notifications";

import { savePreferencesAction } from "../actions";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** How each type is emailed and pushed, and when the daily digest goes out. */
export function PreferencesForm({
  organizationId,
  preferences,
  timeZones,
}: {
  organizationId: string;
  preferences: NotificationPreferences;
  timeZones: string[];
}) {
  const pushOf = new Map(
    preferences.push.map((choice) => [choice.type, choice]),
  );
  const [state, action, pending] = useActionState(
    savePreferencesAction.bind(null, organizationId),
    {},
  );
  return (
    <form action={action} className="space-y-6">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-zinc-500">
          <tr>
            <th className="py-1 font-normal">When</th>
            <th className="py-1 font-normal">Email</th>
            <th className="py-1 font-normal">Phone</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {preferences.email.map((choice) => (
            <tr key={choice.type}>
              <td className="py-2 pr-4">
                {NOTIFICATION_TYPE_DESCRIPTIONS[choice.type]}
                <span className="block text-xs text-zinc-500">
                  Aether-os&apos;s choice:{" "}
                  {choice.defaultDelivery === "off"
                    ? "inbox only"
                    : choice.type === "work_assigned"
                      ? "email when you're responsible or the reviewer"
                      : "email at once"}
                  {pushOf.get(choice.type)?.defaultDelivery === "immediate"
                    ? choice.type === "work_assigned"
                      ? ", pushed to your phone when you're responsible or the reviewer"
                      : ", pushed to your phone"
                    : ""}
                </span>
              </td>
              <td className="py-2">
                <select
                  name={`email:${choice.type}`}
                  aria-label={NOTIFICATION_TYPE_DESCRIPTIONS[choice.type]}
                  defaultValue={choice.delivery}
                  className={inputClass}
                >
                  {EMAIL_DELIVERIES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </td>
              <td className="py-2 pl-2">
                <select
                  name={`push:${choice.type}`}
                  aria-label={`${NOTIFICATION_TYPE_DESCRIPTIONS[choice.type]}: phone`}
                  defaultValue={pushOf.get(choice.type)?.delivery ?? "default"}
                  className={inputClass}
                >
                  {PUSH_DELIVERIES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <fieldset className="space-y-2">
        <legend className="font-medium">The daily digest</legend>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Notifications you get in the digest are gathered into one email a day,
          at this hour.
        </p>
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">
            Hour
            <select
              name="digestHour"
              defaultValue={preferences.digestHour}
              className={inputClass}
            >
              {HOURS.map((hour) => (
                <option key={hour} value={hour}>
                  {String(hour).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Time zone
            <select
              name="timeZone"
              defaultValue={preferences.timeZone}
              className={inputClass}
            >
              {timeZones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>

      <FormError error={state.error} />
      {"saved" in state && state.saved ? (
        <p className="text-sm text-green-700 dark:text-green-400">Saved.</p>
      ) : null}
      <button type="submit" className={buttonClass} disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
