import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@aether-os/harmonia";
import { getAutomation, listAutomationRuns } from "@/lib/api/kairos";
import { requireOrganization } from "@/lib/auth/current";
import {
  automationStatus,
  CONCURRENCY_POLICIES,
  fieldsOf,
  runStatusLabel,
  isApiOnlyTrigger,
  triggerSummary,
} from "@/lib/automations";
import { formatTime } from "@/lib/tasks";

import {
  changeAutomationStatusAction,
  updateAutomationAction,
} from "../actions";
import { AutomationForm } from "../automation-form";
import { automationOptions } from "../options";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/automations/[automationId]">;

/** An automation: what fires it, its runs, and changing it. */
export default function AutomationPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <AutomationDetails {...props} />
    </Suspense>
  );
}

async function AutomationDetails({ params }: Props) {
  const { organizationId, projectId, automationId } = await params;
  const projectPath = `/orgs/${organizationId}/projects/${projectId}`;
  const session = await requireOrganization(
    organizationId,
    `${projectPath}/automations/${automationId}`,
  );
  const token = session.accessToken;
  const [automation, runs, options] = await Promise.all([
    getAutomation(token, organizationId, projectId, automationId),
    listAutomationRuns(token, organizationId, projectId, automationId),
    automationOptions(token, organizationId, projectId),
  ]);
  const ref = { organizationId, projectId, automationId };
  const status = automationStatus(automation.status);
  const repository =
    options.repositories.find(
      (choice) => choice.id === automation.trigger.repositoryLinkId,
    )?.name ??
    (automation.trigger.repositoryLinkId
      ? "a repository no longer linked"
      : null);
  const { action } = automation;
  const agent = options.agents.find(
    (choice) => choice.id === action.task?.agentId,
  )?.name;
  const reviewer = options.agents.find(
    (choice) => choice.id === action.reviewAgent?.agentId,
  )?.name;
  const template = options.templates.find(
    (choice) => choice.id === action.template?.templateId,
  )?.name;
  const runsAs = automation.ownServiceAccount
    ? "its own service account"
    : options.serviceAccounts.find(
        (choice) => choice.id === action.serviceAccountId,
      )?.name;

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link href={`${projectPath}/automations`} className="underline">
              Automations
            </Link>
          </p>
          <h1 className="text-3xl font-bold tracking-tight">
            {automation.name}{" "}
            <span
              className={`ml-1 rounded-full border px-2.5 py-0.5 align-middle text-xs font-medium ${status.classes}`}
            >
              {status.label}
            </span>
          </h1>
          {automation.description ? (
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              {automation.description}
            </p>
          ) : null}
          <p className="mt-2 text-sm">
            {triggerSummary(automation.trigger, repository)}
          </p>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Starts{" "}
            {automation.trigger.type === "ergon.work-assigned"
              ? "the work item's task for the agent made responsible"
              : action.template
                ? `a task from the template ${template ?? "(no longer available)"}`
                : `a task for ${agent ?? "an agent no longer available"}`}
            , running as {runsAs ?? "a service account without a role here"}
            {automation.trigger.type !== "github.issue" ||
            action.workInRepository === false
              ? ""
              : ", in the issue's repository"}
            {(action.reviewArtifactKinds ?? []).length > 0
              ? "; everything it produces needs approval"
              : ""}
            {action.reviewAgent
              ? `, after ${reviewer ?? "an agent no longer available"} has reviewed it`
              : ""}
            .
            {action.concurrency ? (
              <>
                {" "}
                One task at a time per{" "}
                <span className="font-mono">
                  {action.concurrency.key}
                </span>:{" "}
                {CONCURRENCY_POLICIES.find(
                  (entry) => entry.value === action.concurrency?.policy,
                )?.label.toLowerCase()}
                .
              </>
            ) : null}
          </p>
        </div>
        {automation.status === "archived" ? null : (
          <div className="flex gap-2">
            {automation.status === "active" ? (
              <ActionButton
                action={changeAutomationStatusAction.bind(null, {
                  ...ref,
                  change: "pause",
                })}
                label="Pause"
                pendingLabel="Pausing…"
              />
            ) : (
              <ActionButton
                action={changeAutomationStatusAction.bind(null, {
                  ...ref,
                  change: "resume",
                })}
                label="Resume"
                pendingLabel="Resuming…"
                variant="primary"
              />
            )}
            <ActionButton
              action={changeAutomationStatusAction.bind(null, {
                ...ref,
                change: "archive",
              })}
              label="Archive"
              pendingLabel="Archiving…"
              confirm={`Archive ${automation.name}? It stops for good; its runs stay.`}
            />
          </div>
        )}
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">Runs</h2>
        {runs.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            It hasn&apos;t fired yet.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="py-1 font-normal">What</th>
                <th className="py-1 font-normal">By</th>
                <th className="py-1 font-normal">Outcome</th>
                <th className="py-1 font-normal">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {runs.items.map((run) => (
                <tr key={run.id} className="align-top">
                  {"url" in run.event ? (
                    <>
                      <td className="py-2 pr-2">
                        <a
                          href={run.event.url}
                          className="hover:underline"
                          rel="noreferrer"
                          target="_blank"
                        >
                          {run.event.repository}#{run.event.issueNumber}
                        </a>
                      </td>
                      <td className="py-2 pr-2">{run.event.author}</td>
                    </>
                  ) : "title" in run.event ? (
                    <>
                      <td className="py-2 pr-2">{run.event.title}</td>
                      <td className="py-2 pr-2">The assigned agent</td>
                    </>
                  ) : run.event.type === "hephaestus.task" ? (
                    <>
                      <td className="py-2 pr-2">
                        <Link
                          href={`${projectPath}/tasks/${run.event.sourceTaskId}`}
                          className="hover:underline"
                        >
                          A task {run.event.outcome}
                          {run.event.failureReason
                            ? ` (${run.event.failureReason})`
                            : ""}
                        </Link>
                      </td>
                      <td className="py-2 pr-2">The task&apos;s outcome</td>
                    </>
                  ) : run.event.type === "event" ? (
                    <>
                      <td className="py-2 pr-2">{run.event.event}</td>
                      <td className="py-2 pr-2">The event</td>
                    </>
                  ) : (
                    <>
                      <td className="py-2 pr-2">
                        Due {formatTime(run.event.scheduledFor)}
                      </td>
                      <td className="py-2 pr-2">The schedule</td>
                    </>
                  )}
                  <td className="py-2 pr-2">
                    {run.taskId ? (
                      <Link
                        href={`${projectPath}/tasks/${run.taskId}`}
                        className="underline"
                      >
                        {runStatusLabel(run.status)}
                      </Link>
                    ) : (
                      runStatusLabel(run.status)
                    )}
                    {run.rejection ? (
                      <p className="text-xs text-red-700 dark:text-red-300">
                        {run.rejection.message}
                      </p>
                    ) : null}
                  </td>
                  <td className="py-2 text-zinc-600 dark:text-zinc-400">
                    {formatTime(run.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {automation.status === "archived" ? null : isApiOnlyTrigger(
          automation.trigger,
        ) ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          This automation starts agents on work assigned to them in Ergon; it is
          changed through Kairos&apos;s API for now.
        </p>
      ) : (
        <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-panel">
          <h2 className="font-medium">Change it</h2>
          <AutomationForm
            action={updateAutomationAction.bind(null, ref)}
            defaults={fieldsOf(automation)}
            options={options}
            submitLabel="Save"
          />
        </section>
      )}
    </div>
  );
}
