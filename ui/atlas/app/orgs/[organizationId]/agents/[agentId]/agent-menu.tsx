"use client";

import { useActionState, useState } from "react";

import { ArrowUpRightIcon, MoreIcon } from "@aether-os/design";

import type { AgentDraft } from "@/lib/agent-draft";
import type { FormState } from "@/lib/forms";

import { useDismiss } from "../../../../components/use-dismiss";
import type { CreateAgentState } from "../actions";
import { AgentFactory, type FactoryOptions } from "../agent-factory";

const ITEM =
  "block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800";

/**
 * The agent's actions: "Edit configuration" (the create wizard, prefilled
 * from the current version; saving makes the next one) and the "⋯" menu:
 * choosing single tools in Iris, and archiving (after a confirmation; it
 * can't be undone).
 */
export function AgentMenu({
  name,
  base,
  irisAgent,
  versionAction,
  archiveAction,
  options,
  next,
}: {
  name: string;
  base: string;
  /** The agent in Iris, where single tools of a server are chosen. */
  irisAgent: string;
  versionAction: (
    state: CreateAgentState,
    form: FormData,
  ) => Promise<CreateAgentState>;
  archiveAction: () => Promise<FormState>;
  options: FactoryOptions;
  /** The next version's number and the draft it starts from. */
  next: { number: number; initial: AgentDraft };
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  const [archived, archive, archiving] = useActionState<FormState, FormData>(
    () => archiveAction(),
    {},
  );

  return (
    <AgentFactory
      action={versionAction}
      options={options}
      base={base}
      version={next}
      trigger={(openWizard) => (
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={openWizard}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-5 py-3 font-medium text-zinc-900 hover:border-zinc-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-100 dark:hover:border-zinc-500"
          >
            Edit configuration
          </button>
          <div ref={ref} className="relative">
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-haspopup="menu"
              aria-label="More actions"
              className="rounded-xl border border-zinc-300 bg-white p-3 text-zinc-700 hover:border-zinc-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-200 dark:hover:border-zinc-500"
            >
              <MoreIcon width={20} height={20} />
            </button>
            {open ? (
              <div
                role="menu"
                className="absolute right-0 z-30 mt-2 w-60 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
              >
                <a
                  role="menuitem"
                  href={irisAgent}
                  className={`${ITEM} flex items-center justify-between`}
                >
                  Choose single tools in Iris
                  <ArrowUpRightIcon width={14} height={14} />
                </a>
                <form
                  action={archive}
                  onSubmit={(event) => {
                    if (
                      !window.confirm(
                        `Archive ${name}? It takes no new versions or tasks; tasks already running keep their version. This can't be undone.`,
                      )
                    ) {
                      event.preventDefault();
                    }
                  }}
                >
                  <button
                    type="submit"
                    role="menuitem"
                    disabled={archiving}
                    className={`${ITEM} text-amber-700 dark:text-amber-400`}
                  >
                    {archiving ? "Archiving…" : "Archive agent"}
                  </button>
                </form>
                {archived.error ? (
                  <p className="px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                    {archived.error}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      )}
    />
  );
}
