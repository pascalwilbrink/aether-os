"use client";

import { useActionState } from "react";

import { FormError } from "@aether-os/design";

import type { FormState } from "@/lib/forms";
import { sizeOf } from "@/lib/organization-exports";

import type { DownloadState } from "./actions";

const buttonClass =
  "rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300";

/** Where to confirm it's them, when Polis asked for a fresh sign-in. */
function Reauthenticate({ href }: { href?: string }) {
  return href ? (
    <a href={href} className={`inline-block ${buttonClass}`}>
      Confirm it&apos;s you
    </a>
  ) : null;
}

/** Asking for an export of the organization's data (owners). */
export function RequestExportForm({
  action,
  disabled,
}: {
  action: () => Promise<FormState>;
  disabled: boolean;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-3">
      <FormError error={state.error} />
      <Reauthenticate href={state.reauthenticate} />
      <button
        type="submit"
        disabled={pending || disabled}
        className={buttonClass}
      >
        {pending ? "Asking…" : "Export the organization's data"}
      </button>
    </form>
  );
}

/**
 * A ready export's files: the manifest and every part, each a link signed
 * for a short while (asked for when the button is pressed, never kept).
 */
export function DownloadExportForm({
  action,
}: {
  action: () => Promise<DownloadState>;
}) {
  const [state, run, pending] = useActionState(action, {});
  return (
    <form action={run} className="space-y-2">
      <FormError error={state.error} />
      <Reauthenticate href={state.reauthenticate} />
      {state.files ? (
        <ul className="space-y-1 text-sm">
          {state.files.map((file) => (
            <li
              key={file.fileName}
              className="flex flex-wrap justify-between gap-4"
            >
              <a
                href={file.url}
                download={file.fileName}
                rel="noreferrer"
                className="font-mono break-all text-zinc-900 underline underline-offset-2 dark:text-zinc-100"
              >
                {file.fileName}
              </a>
              <span className="text-zinc-500">{sizeOf(file.sizeBytes)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Signing the links…" : "Download"}
        </button>
      )}
      {state.files ? (
        <p className="text-xs text-zinc-500">
          These links work for a few minutes. The manifest lists every part with
          its SHA-256.
        </p>
      ) : null}
    </form>
  );
}
