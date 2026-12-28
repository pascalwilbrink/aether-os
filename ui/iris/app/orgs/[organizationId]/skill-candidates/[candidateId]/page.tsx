import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import {
  getAgent,
  getSkillCandidate,
  getSkillCandidateRevision,
  listSkillCandidateRevisions,
} from "@/lib/api/agora";
import { requireOrganization } from "@/lib/auth/current";
import {
  CANDIDATE_STATUS_LABELS,
  candidateActions,
  CHECK_LABELS,
  commentLine,
  comparisonLine,
  evaluationSentence,
  needsAcknowledgement,
} from "@/lib/skill-candidates";
import { formatBytes } from "@/lib/skills";
import { formatTime } from "@/lib/tasks";

import { SkillForm } from "../../skills/skill-form";
import { decideCandidateAction, reviseCandidateAction } from "../actions";
import {
  ApproveForm,
  RejectForm,
  RequestChangesForm,
} from "../candidate-forms";
import { inputClass } from "@aether-os/design";

type Props = PageProps<"/orgs/[organizationId]/skill-candidates/[candidateId]">;

/** One candidate: its revision (`?revision=`, else the latest), checks, evaluation, files and the decisions it allows. */
export default function SkillCandidatePage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Candidate {...props} />
    </Suspense>
  );
}

async function Candidate({ params, searchParams }: Props) {
  const { organizationId, candidateId } = await params;
  const query = await searchParams;
  const path = `/orgs/${organizationId}/skill-candidates/${candidateId}`;
  const session = await requireOrganization(organizationId, path);
  const token = session.accessToken;
  const [candidate, revisions] = await Promise.all([
    getSkillCandidate(token, organizationId, candidateId),
    listSkillCandidateRevisions(token, organizationId, candidateId),
  ]);
  const asked = Number(
    typeof query.revision === "string" ? query.revision : NaN,
  );
  const shownNumber =
    Number.isInteger(asked) && asked >= 1 && asked < candidate.latestRevision
      ? asked
      : candidate.latestRevision;
  const [revision, agent] = await Promise.all([
    shownNumber === candidate.latestRevision
      ? candidate.revision
      : getSkillCandidateRevision(
          token,
          organizationId,
          candidateId,
          shownNumber,
        ),
    getAgent(token, organizationId, candidate.agentId).catch(() => null),
  ]);
  const latest = shownNumber === candidate.latestRevision;
  const actions = candidateActions(candidate);
  const ref = { organizationId, candidateId };
  const decide = (decision: Parameters<typeof decideCandidateAction>[1]) =>
    decideCandidateAction.bind(null, ref, decision);
  const skillMd =
    candidate.revision.files?.find((file) => file.path === "SKILL.md")
      ?.content ?? "";

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link
              href={`/orgs/${organizationId}/skill-candidates`}
              className="underline"
            >
              Skill candidates
            </Link>
          </p>
          <h1 className="font-mono text-2xl font-semibold">
            {candidate.name}{" "}
            <span className="align-middle font-sans text-sm font-normal text-zinc-500">
              {CANDIDATE_STATUS_LABELS[candidate.status]}
            </span>
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {candidate.baseVersion ? (
              <>
                The next version of{" "}
                {candidate.skillId ? (
                  <Link
                    href={`/orgs/${organizationId}/skills/${candidate.skillId}?version=${candidate.baseVersion}`}
                    className="underline"
                  >
                    {candidate.name} {candidate.baseVersion}
                  </Link>
                ) : (
                  candidate.name
                )}
              </>
            ) : (
              "A new skill"
            )}
            , for{" "}
            <Link
              href={`/orgs/${organizationId}/agents/${candidate.agentId}`}
              className="underline"
            >
              {agent?.name ?? "the agent"}
            </Link>
            . Proposed by {candidate.createdBy} on{" "}
            {formatTime(candidate.createdAt)}.
          </p>
          {candidate.status === "approved" && candidate.skillId ? (
            <p className="text-sm">
              Published as{" "}
              <Link
                href={`/orgs/${organizationId}/skills/${candidate.skillId}?version=${candidate.skillVersion}`}
                className="underline"
              >
                version {candidate.skillVersion}
              </Link>
              ; {candidate.draftedAgentVersionIds.length} agent{" "}
              {candidate.draftedAgentVersionIds.length === 1
                ? "version"
                : "versions"}{" "}
              drafted with it, for people to publish (
              <Link
                href={`/orgs/${organizationId}/agents/${candidate.agentId}`}
                className="underline"
              >
                the agent&apos;s
              </Link>{" "}
              first).
            </p>
          ) : null}
        </div>
        {actions.withdraw ? (
          <ActionButton
            action={decide("withdraw")}
            label="Withdraw"
            pendingLabel="Withdrawing…"
            confirmText="Withdraw this candidate? Its evaluation stops."
          />
        ) : null}
      </div>

      {revisions.items.length > 1 ? (
        <nav className="flex flex-wrap gap-3 text-sm">
          {revisions.items.map((item) => (
            <Link
              key={item.id}
              href={`${path}?revision=${item.revision}`}
              className={
                item.revision === shownNumber ? "font-medium" : "underline"
              }
            >
              Revision {item.revision}
            </Link>
          ))}
        </nav>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-medium">
          Revision {revision.revision}
          {latest ? "" : " (an earlier one)"}
        </h2>
        <p className="text-sm">{revision.description}</p>
        <p className="text-sm text-zinc-500">
          {revision.fileCount} {revision.fileCount === 1 ? "file" : "files"} ·{" "}
          {formatBytes(revision.sizeBytes)} · by {revision.proposedBy}
          {revision.source.kind === "task" && revision.source.taskId
            ? " (a curator's task)"
            : ""}{" "}
          on {formatTime(revision.createdAt)}
        </p>
        <div className="rounded-lg border border-zinc-200 p-4 text-sm whitespace-pre-wrap dark:border-zinc-800">
          {revision.rationale}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Checks</h2>
        {revision.checks.errors.length + revision.checks.warnings.length ===
        0 ? (
          <p className="text-sm text-zinc-500">Nothing found.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {[
              ...revision.checks.errors.map((c) => ({ ...c, error: true })),
              ...revision.checks.warnings.map((c) => ({ ...c, error: false })),
            ].map((check, index) => (
              <li key={index}>
                <span
                  className={
                    check.error
                      ? "text-red-700 dark:text-red-400"
                      : "text-amber-700 dark:text-amber-400"
                  }
                >
                  {check.error ? "Error" : "Warning"}:{" "}
                  {CHECK_LABELS[check.code]}
                </span>
                {check.path ? (
                  <span className="font-mono"> {check.path}</span>
                ) : null}{" "}
                <span className="text-zinc-600 dark:text-zinc-400">
                  {check.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Evaluation</h2>
        <p className="text-sm">{evaluationSentence(revision.evaluation)}</p>
        {revision.evaluation.comparisons.length > 0 ? (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {revision.evaluation.comparisons.map((comparison, index) => (
              <li key={index}>{comparisonLine(comparison)}</li>
            ))}
          </ul>
        ) : null}
        {revision.trialAgentVersionId ? (
          <p className="text-sm text-zinc-500">
            Run in a trial version of the agent (
            <Link
              href={`/orgs/${organizationId}/agents/${candidate.agentId}`}
              className="underline"
            >
              its versions
            </Link>
            ); its comparisons are on the evaluation project&apos;s Evaluations
            tab.
          </p>
        ) : null}
      </section>

      {revision.review ? (
        <section className="space-y-2">
          <h2 className="font-medium">Review</h2>
          <p className="text-sm">
            {revision.review.decision === "approved"
              ? "Approved"
              : revision.review.decision === "rejected"
                ? "Rejected"
                : "Changes requested"}{" "}
            by {revision.review.decidedBy} on{" "}
            {formatTime(revision.review.decidedAt)}
            {revision.review.acknowledgeUnevaluated
              ? ", acknowledging it wasn't fully evaluated"
              : ""}
            .
          </p>
          {revision.review.comment ? (
            <p className="text-sm whitespace-pre-wrap">
              {revision.review.comment}
            </p>
          ) : null}
          {revision.review.comments.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {revision.review.comments.map((comment, index) => (
                <li key={index} className="whitespace-pre-wrap">
                  {commentLine(comment)}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-medium">Files</h2>
        {(revision.files ?? []).map((file) => (
          <details
            key={file.path}
            open={file.path === "SKILL.md"}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800"
          >
            <summary className="cursor-pointer px-4 py-2 font-mono text-sm">
              {file.path}
            </summary>
            <pre className="overflow-x-auto border-t border-zinc-200 p-4 text-sm whitespace-pre-wrap dark:border-zinc-800">
              {file.content}
            </pre>
          </details>
        ))}
      </section>

      {latest && (actions.approve || actions.reject) ? (
        <section className="space-y-4">
          <h2 className="font-medium">Decide</h2>
          {candidate.status === "below_bar" ? (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              It didn&apos;t meet the bar, so it can&apos;t be approved: send it
              back or reject it.
            </p>
          ) : null}
          <div className="grid gap-6 md:grid-cols-3">
            {actions.approve ? (
              <ApproveForm
                action={decide("approve")}
                acknowledge={needsAcknowledgement(revision.evaluation)}
              />
            ) : null}
            {actions.requestChanges ? (
              <RequestChangesForm action={decide("request-changes")} />
            ) : null}
            {actions.reject ? <RejectForm action={decide("reject")} /> : null}
          </div>
        </section>
      ) : null}

      {actions.revise ? (
        <section className="space-y-3">
          <h2 className="font-medium">
            Revision {candidate.latestRevision + 1}
          </h2>
          <SkillForm
            key={candidate.latestRevision}
            action={reviseCandidateAction.bind(null, ref)}
            skillMd={skillMd}
            keptFiles={(candidate.revision.files ?? [])
              .map((file) => file.path)
              .filter((filePath) => filePath !== "SKILL.md")}
            submitLabel="Propose this revision"
          >
            <label className="block text-sm">
              What changed
              <textarea
                name="rationale"
                required
                rows={3}
                className={inputClass}
              />
            </label>
          </SkillForm>
        </section>
      ) : null}
    </div>
  );
}
