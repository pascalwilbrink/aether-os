import { inputClass } from "@aether-os/harmonia";

import { EXPIRY_DAYS, INVITATION_ROLES } from "@/lib/invitations";

/**
 * The role someone is invited with and how many days the invitation lasts
 * (`invitationRole`, `invitationDays`), for a form's Server Function.
 */
export function InvitationFields({
  role,
  days,
}: {
  /** What was submitted, after a refusal. */
  role?: string;
  days?: string;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="block text-sm">
        Role
        <select
          name="invitationRole"
          defaultValue={role ?? "member"}
          className={`${inputClass} w-36`}
        >
          {INVITATION_ROLES.map(({ role: value, label, hint }) => (
            <option key={value} value={value} title={hint}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        Expires after (days)
        <input
          name="invitationDays"
          type="number"
          min={EXPIRY_DAYS.min}
          max={EXPIRY_DAYS.max}
          step={1}
          defaultValue={days ?? String(EXPIRY_DAYS.default)}
          className={`${inputClass} w-28`}
        />
      </label>
    </div>
  );
}
