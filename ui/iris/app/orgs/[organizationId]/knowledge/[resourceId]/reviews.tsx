import type { KnowledgeReview } from "@/lib/api";
import { reviewStateLabel } from "@/lib/episteme";
import { formatTime } from "@/lib/tasks";

const DECISIONS = {
  approve: "approved",
  reject: "rejected",
  request_changes: "asked for changes",
} as const;

/** A version's reviews: each time it was submitted, with the decisions. */
export function Reviews({
  reviews,
  personName,
  userName,
}: {
  reviews: KnowledgeReview[];
  personName: (id: string) => string;
  userName: (sub: string) => string | undefined;
}) {
  if (reviews.length === 0) return null;
  return (
    <ul className="space-y-3 text-sm">
      {reviews.map((review) => (
        <li
          key={review.id}
          className="space-y-1 rounded-md border border-zinc-200 p-3 dark:border-zinc-800"
        >
          <p>
            <span className="font-medium">Round {review.round}</span>:{" "}
            {reviewStateLabel(review.state)} · submitted by{" "}
            {userName(review.requestedBy.sub) ?? "someone"}{" "}
            {formatTime(review.requestedAt)}
            {review.closedAt ? `, closed ${formatTime(review.closedAt)}` : ""}
          </p>
          {review.comment ? (
            <p className="whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
              {review.comment}
            </p>
          ) : null}
          {review.decisions.map((decision) => (
            <p key={decision.id} className="text-zinc-700 dark:text-zinc-300">
              {decision.personId
                ? personName(decision.personId)
                : (userName(decision.decidedBy.sub) ?? "Someone")}{" "}
              {DECISIONS[decision.decision]} {formatTime(decision.decidedAt)}
              {decision.comment ? (
                <span className="block whitespace-pre-wrap pl-3 text-zinc-600 dark:text-zinc-400">
                  {decision.comment}
                </span>
              ) : null}
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}
