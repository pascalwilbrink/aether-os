"use client";

import { useRef, type ReactNode } from "react";

import { CloseIcon, PlusIcon } from "@aether-os/harmonia";

/**
 * A page's button and the form it opens, in a dialog: "primary" for
 * creating (e.g. "New department"; the form's action redirects to what it
 * made), "secondary" for managing what the page shows. A refused form stays
 * open with the service's message.
 */
export function CreateDialog({
  label,
  title,
  description,
  variant = "primary",
  children,
}: {
  label: string;
  title: string;
  description: string;
  variant?: "primary" | "secondary";
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = `${label.toLowerCase().replace(/\W+/g, "-")}-title`;
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className={
          variant === "primary"
            ? "inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-medium text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500"
            : "inline-flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-5 py-3 font-medium text-zinc-900 hover:border-zinc-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-100 dark:hover:border-zinc-500"
        }
      >
        {variant === "primary" ? <PlusIcon width={18} height={18} /> : null}
        {label}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(event) => {
          // A click on the backdrop (the dialog itself, outside its panel) closes it.
          if (event.target === dialog.current) dialog.current.close();
        }}
        className="m-auto w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm dark:border-zinc-800 dark:bg-[#141418] dark:text-zinc-100"
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-6 py-5 dark:border-zinc-800">
          <div>
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <p className="mt-1 text-sm text-zinc-500">{description}</p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Close"
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <CloseIcon width={18} height={18} />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">{children}</div>
      </dialog>
    </>
  );
}
