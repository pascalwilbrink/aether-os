import type { Execution } from "@/lib/api";
import { agentReviewLabel } from "@/lib/tasks";

type Review = Execution["agentReviews"][number];

/**
 * What the task's reviewing agent said about an execution's result
 * (docs/agent-reviews.md): the last review open, earlier ones folded.
 */
export function AgentReviews({
  reviews,
  reviewer,
}: {
  reviews: Review[];
  /** The reviewing agent's name. */
  reviewer: string;
}) {
  const last = reviews.at(-1);
  if (!last) return null;
  const earlier = reviews.slice(0, -1);
  return (
    <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-panel">
      <h4 className="font-medium">Reviewed by {reviewer}</h4>
      <ReviewView review={last} />
      {earlier.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-zinc-600 dark:text-zinc-400">
            {earlier.length === 1
              ? "1 earlier review"
              : `${earlier.length} earlier reviews`}
          </summary>
          <div className="mt-3 space-y-4">
            {earlier.toReversed().map((review) => (
              <ReviewView key={review.round} review={review} />
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}

function ReviewView({ review }: { review: Review }) {
  const label = agentReviewLabel(review);
  return (
    <div className="space-y-2 text-sm">
      <p
        className={
          label.attention ? "text-amber-700 dark:text-amber-300" : undefined
        }
      >
        Review {review.round}: {label.text}
      </p>
      {review.summary ? (
        <p className="whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">
          {review.summary}
        </p>
      ) : null}
      {review.findings.length > 0 ? (
        <ul className="space-y-2">
          {review.findings.map((finding, index) => (
            <li key={index}>
              <span
                className={`mr-2 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                  finding.severity === "blocking"
                    ? "bg-amber-50 text-amber-700 border-amber-200 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300"
                    : "bg-zinc-100 text-zinc-600 border-zinc-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
                }`}
              >
                {finding.severity === "blocking" ? "Blocking" : "Note"}
              </span>
              {finding.file ? (
                <span className="mr-2 font-mono text-xs break-all">
                  {finding.file}
                  {finding.line ? `:${finding.line}` : ""}
                </span>
              ) : null}
              <span className="whitespace-pre-wrap">{finding.problem}</span>
              {finding.evidence ? (
                <p className="mt-1 text-xs whitespace-pre-wrap text-zinc-500">
                  How to see it: {finding.evidence}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
