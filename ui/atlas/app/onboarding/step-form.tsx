"use client";

import Link from "next/link";
import {
  useActionState,
  useState,
  startTransition,
  type ReactNode,
} from "react";

import { ArrowRightIcon } from "@aether-os/design";

import type { SkippableStep } from "@/lib/api/initium";

import { skipAction, type StepState } from "./actions";
import { PRIMARY, QUIET } from "./styles";

/** What every skippable step's form gets. */
export interface StepProps {
  id: string;
  back?: string;
  /** Not once it's half done: then it has to be finished. */
  maySkip: boolean;
}

/**
 * A step's form: its fields, what's wrong, and Back, Skip and Continue.
 * `check` says what's wrong before anything is sent. The fields are the
 * step's own state, so a refusal keeps what was typed.
 */
export function StepForm({
  check,
  submit,
  submitLabel = "Continue",
  pendingLabel = "Saving…",
  back,
  skip,
  children,
}: {
  check: () => string | null;
  submit: () => Promise<StepState>;
  submitLabel?: string;
  pendingLabel?: string;
  back?: string;
  skip?: { id: string; step: SkippableStep };
  children: ReactNode;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [state, run, pending] = useActionState<
    StepState,
    () => Promise<StepState>
  >((_, action) => action(), {});
  const send = (action: () => Promise<StepState>) =>
    startTransition(() => run(action));
  const error = problem ?? (pending ? undefined : state.error);

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const wrong = check();
        setProblem(wrong);
        if (!wrong) send(submit);
      }}
    >
      <div className="space-y-6 px-6 py-8 sm:px-10">
        {children}
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
          >
            {error}
          </p>
        ) : null}
      </div>
      <Footer back={back}>
        {skip ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setProblem(null);
              send(() => skipAction(skip.id, skip.step));
            }}
            className={QUIET}
          >
            Skip for now
          </button>
        ) : null}
        <button type="submit" disabled={pending} className={PRIMARY}>
          {pending ? pendingLabel : submitLabel}
          {pending ? null : <ArrowRightIcon width={18} height={18} />}
        </button>
      </Footer>
    </form>
  );
}

export function Footer({
  back,
  children,
}: {
  back?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-6 py-5 sm:px-10 dark:border-zinc-800">
      <Link href={back ?? "/orgs"} className={QUIET}>
        {back ? "Back" : "Cancel"}
      </Link>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

/** Which departments a team or a colleague is in. */
export function DepartmentChips({
  label,
  departments,
  selected,
  onChange,
  disabled = false,
}: {
  label: string;
  departments: { key: string; name: string }[];
  selected: string[];
  onChange: (keys: string[]) => void;
  disabled?: boolean;
}) {
  if (departments.length === 0) return null;
  return (
    <div role="group" aria-label={label} className="mt-3 flex flex-wrap gap-2">
      {departments.map(({ key, name }) => {
        const on = selected.includes(key);
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() =>
              onChange(
                on ? selected.filter((k) => k !== key) : [...selected, key],
              )
            }
            className={`rounded-full border px-3 py-1 text-xs disabled:opacity-60 ${
              on
                ? "border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-200"
                : "border-zinc-300 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-400"
            }`}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}
