"use client";

import { useOptimistic, useState, useTransition } from "react";

import { CloseIcon, FormError, PlusIcon } from "@aether-os/design";

import type { AgentPlacementRequest } from "@/lib/api/polis";
import type { FormState } from "@/lib/forms";

import { FIELD } from "./styles";

type Placement = Pick<AgentPlacementRequest, "departmentId" | "teamIds">;
type Option = { id: string; name: string };

/** The agent's department and teams, saved as they're chosen. */
export function PlacementForm({
  save,
  editable,
  departmentId,
  teamIds,
  departments,
  teams,
}: Placement & {
  save: (change: Partial<AgentPlacementRequest>) => Promise<FormState>;
  editable: boolean;
  departments: Option[];
  teams: Option[];
}) {
  const [shown, show] = useOptimistic<Placement, Partial<Placement>>(
    { departmentId, teamIds },
    (current, change) => ({ ...current, ...change }),
  );
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const change = (next: Partial<Placement>) =>
    startTransition(async () => {
      show(next);
      setError((await save(next)).error);
    });

  const members = teams.filter((team) => shown.teamIds.includes(team.id));
  const others = teams.filter((team) => !shown.teamIds.includes(team.id));
  const disabled = !editable || pending;

  return (
    <div className="space-y-6 px-6 pt-2 pb-6" aria-busy={pending}>
      <label className="block text-sm text-zinc-500">
        Department
        <select
          value={shown.departmentId ?? ""}
          disabled={disabled}
          onChange={(event) =>
            change({ departmentId: event.target.value || null })
          }
          className={FIELD}
        >
          <option value="">No department</option>
          {departments.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <div>
        <p className="text-sm text-zinc-500">Teams</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {members.map(({ id, name }) => (
            <span
              key={id}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-[#17171d] dark:text-zinc-100"
            >
              {name}
              {editable ? (
                <button
                  type="button"
                  disabled={pending}
                  aria-label={`Take the agent out of ${name}`}
                  onClick={() =>
                    change({
                      teamIds: shown.teamIds.filter((team) => team !== id),
                    })
                  }
                  className="-mr-1 rounded p-0.5 text-zinc-400 hover:text-zinc-900 disabled:opacity-50 dark:hover:text-zinc-100"
                >
                  <CloseIcon width={14} height={14} />
                </button>
              ) : null}
            </span>
          ))}
          {editable && others.length > 0 ? (
            <span className="relative inline-flex items-center gap-1.5 rounded-xl border border-dashed border-zinc-300 px-3 py-2 text-sm text-zinc-500 focus-within:ring-2 focus-within:ring-violet-500/40 hover:border-zinc-400 dark:border-zinc-700 dark:hover:border-zinc-500">
              <PlusIcon width={14} height={14} />
              Add team
              {/* Over the label, so the button opens the list itself. */}
              <select
                aria-label="Add team"
                value=""
                disabled={pending}
                onChange={(event) =>
                  change({ teamIds: [...shown.teamIds, event.target.value] })
                }
                className="absolute inset-0 w-full cursor-pointer opacity-0 disabled:cursor-default"
              >
                <option value="" disabled>
                  Choose a team
                </option>
                {others.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </span>
          ) : null}
          {members.length === 0 && (!editable || others.length === 0) ? (
            <p className="text-sm text-zinc-500">
              {teams.length === 0
                ? "The organization has no teams."
                : "In no team."}
            </p>
          ) : null}
        </div>
      </div>
      <FormError error={error} />
    </div>
  );
}
