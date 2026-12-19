"use client";

import { useActionState } from "react";

import { buttonClass, FormError } from "@aether-os/harmonia";

import type { FormState } from "@/lib/forms";

import { InvitationFields } from "../../../../components/invitation-fields";

/** Invites someone (again): the role and how long it lasts. */
export function InviteForm({
  action,
  submitLabel,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submitLabel: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-2">
      <InvitationFields
        role={state.values?.text.invitationRole}
        days={state.values?.text.invitationDays}
      />
      <FormError error={state.error} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Inviting…" : submitLabel}
      </button>
    </form>
  );
}
