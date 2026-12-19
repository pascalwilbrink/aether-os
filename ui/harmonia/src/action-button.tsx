"use client";

import { useActionState } from "react";

import {
  buttonClass,
  dangerButtonClass,
  FormError,
  secondaryButtonClass,
} from "./form.js";

interface ActionState {
  error?: string;
}

/**
 * One button that runs a Server Function (archive, publish, remove), after
 * `confirm` if given, and shows its error.
 */
export function ActionButton({
  action,
  label,
  pendingLabel,
  confirm,
  variant = "secondary",
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  label: string;
  pendingLabel?: string;
  confirm?: string;
  variant?: "primary" | "secondary" | "danger";
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form
      action={run}
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
      className="inline-flex flex-col items-start gap-1"
    >
      <button
        type="submit"
        disabled={pending}
        className={
          variant === "primary"
            ? buttonClass
            : variant === "danger"
              ? dangerButtonClass
              : secondaryButtonClass
        }
      >
        {pending ? (pendingLabel ?? `${label}…`) : label}
      </button>
      <FormError error={state.error} />
    </form>
  );
}
