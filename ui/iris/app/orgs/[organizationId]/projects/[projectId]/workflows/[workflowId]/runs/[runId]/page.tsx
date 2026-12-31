import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { ApiError } from "@/lib/api/http";
import {
  getAutomation,
  getWorkflow,
  getWorkflowRun,
  listWorkflowVersions,
} from "@/lib/api/kairos";
import { requireOrganization } from "@/lib/auth/current";
import { formatTime } from "@/lib/tasks";
import {
  branchesText,
  conditionText,
  resultEntries,
  runFailureText,
  startedByText,
  stepDepths,
  stepRunStatus,
  waitingApprovals,
  workflowRunStatus,
} from "@/lib/workflows";

import { cancelRunAction, decideApprovalAction } from "../../../actions";
import { RefreshWhileRunning } from "../../../refresh-while-running";
import { ApprovalForm } from "../../../workflow-forms";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/workflows/[workflowId]/runs/[runId]">;

/** One run of a workflow: every step it ran, its approvals to decide, cancelling it. */
export default function WorkflowRunPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <RunView {...props} />
    </Suspense>
  );
}

const muted = "text-sm text-zinc-600 dark:text-zinc-400";

async function RunView({ params }: Props) {
  const { organizationId, projectId, workflowId, runId } = await params;
  const projectPath = `/orgs/${organizationId}/projects/${projectId}`;
  const workflowPath = `${projectPath}/workflows/${workflowId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${workflowPath}/runs/${runId}`,
  );
  const missing = (error: unknown): never => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  };
  const [workflow, run, versions] = await Promise.all([
    getWorkflow(token, organizationId, projectId, workflowId).catch(missing),
    getWorkflowRun(token, organizationId, projectId, workflowId, runId).catch(
      missing,
    ),
    listWorkflowVersions(token, organizationId, projectId, workflowId),
  ]);
  const automation = run.automationId
    ? await getAutomation(
        token,
        organizationId,
        projectId,
        run.automationId,
      ).catch(() => null)
    : null;
  const definition = versions.items.find(
    ({ id }) => id === run.workflowVersionId,
  )?.definition;

  const ref = { organizationId, projectId, workflowId, runId };
  const status = workflowRunStatus(run.status);
  const failure = runFailureText(run.failure);
  const approvals = new Set(waitingApprovals(run.steps).map(({ id }) => id));
  const depths = stepDepths(run.steps);
  const keyOf = new Map(run.steps.map((step) => [step.id, step.key]));

  return (
    <div className="space-y-6">
      <RefreshWhileRunning running={run.status === "running"} />
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className={muted}>
            <Link href={`${projectPath}/workflows`} className="underline">
              Workflows
            </Link>{" "}
            ›{" "}
            <Link href={workflowPath} className="underline">
              {workflow.name}
            </Link>
          </p>
          <h1 className="text-2xl font-semibold">
            Run of {formatTime(run.createdAt)}
            <span
              className={`ml-2 rounded-full px-2 py-0.5 align-middle text-xs font-medium ${status.classes}`}
            >
              {status.label}
            </span>
          </h1>
          <p className={`mt-1 ${muted}`}>
            Version {run.workflowVersionNumber}, started{" "}
            {startedByText(run, { automation: automation?.name ?? null })}
            {run.workItemId ? (
              <>
                {" "}
                (
                <Link
                  href={`${projectPath}/work/${run.workItemId}`}
                  className="underline"
                >
                  the work item
                </Link>
                )
              </>
            ) : null}
            .{" "}
            {run.endedAt
              ? `Ended ${formatTime(run.endedAt)}.`
              : run.currentStep
                ? `Now at ${run.currentStep}.`
                : null}
          </p>
          {failure ? (
            <p
              role="alert"
              className="mt-2 rounded-md bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
            >
              {failure}
            </p>
          ) : null}
        </div>
        {run.status === "running" ? (
          <ActionButton
            action={cancelRunAction.bind(null, {
              ...ref,
              version: run.version,
            })}
            label="Cancel run"
            pendingLabel="Cancelling…"
            confirmText="Cancel this run? A task it's running is cancelled too."
          />
        ) : null}
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Steps</h2>
        {run.steps.length === 0 ? (
          <p className={muted}>No steps have run yet.</p>
        ) : (
          <ol className="space-y-3">
            {run.steps.map((step) => {
              const stepStatus = stepRunStatus(step.status);
              const defined = definition?.steps[step.key];
              const title =
                defined && defined.type === "approval" ? defined.title : null;
              const depth = depths.get(step.id) ?? 0;
              return (
                <li
                  key={step.id}
                  style={
                    depth ? { marginLeft: `${depth * 1.5}rem` } : undefined
                  }
                  className={`rounded-lg border p-3 text-sm ${
                    approvals.has(step.id)
                      ? "border-amber-300 dark:border-amber-800"
                      : "border-zinc-200 dark:border-zinc-800"
                  }`}
                >
                  <p>
                    <span className="font-mono">{step.key}</span>{" "}
                    <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs dark:bg-zinc-800">
                      {step.type}
                    </span>
                    <span
                      className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${stepStatus.classes}`}
                    >
                      {stepStatus.label}
                    </span>
                    <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">
                      {formatTime(step.startedAt)}
                      {step.endedAt ? ` – ${formatTime(step.endedAt)}` : ""}
                    </span>
                  </p>
                  {step.parentStepRunId ? (
                    <p className={muted}>
                      In {keyOf.get(step.parentStepRunId) ?? "a parallel step"}
                      &apos;s branch {step.branch}.
                    </p>
                  ) : null}
                  {step.branches ? (
                    <p className={muted}>
                      Branches: {branchesText(step.branches)}.
                    </p>
                  ) : null}
                  {step.taskId ? (
                    <p>
                      <Link
                        href={`${projectPath}/tasks/${step.taskId}`}
                        className="underline"
                      >
                        Its task
                      </Link>
                    </p>
                  ) : null}
                  {step.event ? (
                    <p className={muted}>
                      Waits for {step.event.name}
                      {step.event.when
                        ? ` where ${conditionText(step.event.when)}`
                        : ""}
                      .
                    </p>
                  ) : null}
                  {step.wakeAt && step.status === "waiting" ? (
                    <p className={muted}>
                      {step.type === "wait" ? "Goes on" : "Stops waiting"} at{" "}
                      {formatTime(step.wakeAt)}.
                    </p>
                  ) : null}
                  {resultEntries(step.result).length ? (
                    <dl className="mt-1 grid grid-cols-[max-content_1fr] gap-x-3 text-xs">
                      {resultEntries(step.result).map(([name, value]) => (
                        <div key={name} className="contents">
                          <dt className="text-zinc-500 dark:text-zinc-400">
                            {name}
                          </dt>
                          <dd className="break-all">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  {approvals.has(step.id) ? (
                    <div className="mt-3 space-y-2">
                      <p className="font-medium">
                        Waiting for an approval
                        {title ? `: ${title}` : ""}
                      </p>
                      {defined &&
                      defined.type === "approval" &&
                      defined.instructions ? (
                        <p className={`whitespace-pre-wrap ${muted}`}>
                          {defined.instructions}
                        </p>
                      ) : null}
                      <ApprovalForm
                        action={decideApprovalAction.bind(null, {
                          ...ref,
                          stepRunId: step.id,
                        })}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
