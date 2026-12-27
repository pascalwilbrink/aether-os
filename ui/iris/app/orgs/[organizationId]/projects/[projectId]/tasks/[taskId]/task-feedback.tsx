"use client";

import { useActionState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

import type { TaskFeedback } from "@/lib/api";

import { feedbackAction, type FormState, type ProjectRef } from "../../actions";

/**
 * The person's rating of a finished task's result (docs/outcomes.md,
 * Feedback): good or bad with an optional comment, changed or withdrawn.
 * The agent's outcomes count the rating, never the comment.
 */
export function TaskFeedbackForm({
  task,
  mine,
}: {
  task: ProjectRef & { taskId: string };
  mine: TaskFeedback | null;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    feedbackAction.bind(null, task),
    {},
  );
  const chosen = (rating: "good" | "bad") =>
    mine?.rating === rating ? buttonClass : secondaryButtonClass;
  return (
    <form action={action} className="space-y-2">
      <FormError error={state.error} />
      <label className="block text-sm">
        Comment <span className="text-zinc-500">(optional, only here)</span>
        <textarea
          name="comment"
          rows={2}
          maxLength={2000}
          defaultValue={state.values?.comment ?? mine?.comment ?? ""}
          className={inputClass}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          name="rating"
          value="good"
          disabled={pending}
          aria-pressed={mine?.rating === "good"}
          className={chosen("good")}
        >
          Good result
        </button>
        <button
          type="submit"
          name="rating"
          value="bad"
          disabled={pending}
          aria-pressed={mine?.rating === "bad"}
          className={chosen("bad")}
        >
          Bad result
        </button>
        {mine ? (
          <button
            type="submit"
            name="rating"
            value="withdraw"
            disabled={pending}
            className="text-sm underline"
          >
            Withdraw my rating
          </button>
        ) : null}
      </div>
    </form>
  );
}
