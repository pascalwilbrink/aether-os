import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { listAgents } from "@/lib/api/agora";
import { listTaskTemplates } from "@/lib/api/hephaestus";
import { ApiError, orUnavailable } from "@/lib/api/http";
import {
  getWorkflow,
  listAutomations,
  listWorkflowRuns,
  listWorkflowVersions,
  listAutomationEvents,
} from "@/lib/api/kairos";
import { listServiceAccounts } from "@/lib/api/pistis";
import { listProjectMemberships } from "@/lib/api/polis";
import { listRepositoryLinks } from "@/lib/api/proxenos";
import { requireOrganization } from "@/lib/auth/current";
import { repositoryChoices } from "@/lib/github";
import { runnableServiceAccounts } from "@/lib/members";
import { formatTime } from "@/lib/tasks";
import {
  definitionText,
  editorStart,
  inputNamesOf,
  inputsTemplate,
  startedByText,
  workflowRunStatus,
  workflowStatus,
  workflowVersionStatus,
} from "@/lib/workflows";

import {
  archiveWorkflowAction,
  publishVersionAction,
  saveDefinitionAction,
  startRunAction,
  updateWorkflowAction,
} from "../actions";
import {
  DefinitionEditor,
  StartRunForm,
  StepList,
  WorkflowDetailsForm,
} from "../workflow-forms";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/workflows/[workflowId]">;

/** A workflow: its runs, starting one by hand, its versions and the editor for the next. */
export default function WorkflowPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <WorkflowView {...props} />
    </Suspense>
  );
}

const section =
  "space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800";
const muted = "text-sm text-zinc-600 dark:text-zinc-400";

async function WorkflowView({ params }: Props) {
  const { organizationId, projectId, workflowId } = await params;
  const projectPath = `/orgs/${organizationId}/projects/${projectId}`;
  const path = `${projectPath}/workflows/${workflowId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    path,
  );
  const workflow = await getWorkflow(
    token,
    organizationId,
    projectId,
    workflowId,
  ).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  const [
    versions,
    runs,
    automations,
    agents,
    accounts,
    grants,
    links,
    templates,
    events,
  ] = await Promise.all([
      listWorkflowVersions(token, organizationId, projectId, workflowId),
      listWorkflowRuns(token, organizationId, projectId, workflowId),
      orUnavailable(listAutomations(token, organizationId, projectId)),
      orUnavailable(listAgents(token, organizationId)),
      orUnavailable(listServiceAccounts(token, organizationId)),
      orUnavailable(listProjectMemberships(token, organizationId, projectId)),
      orUnavailable(listRepositoryLinks(token, organizationId, projectId)),
      orUnavailable(listTaskTemplates(token, organizationId, projectId)),
      // Kairos's catalogue for event steps: none when it can't be read (the form says so).
      listAutomationEvents(token).then(
        (list) => list.items,
        () => [],
      ),
    ]);

  const ref = { organizationId, projectId, workflowId };
  const active = workflow.status === "active";
  const status = workflowStatus(workflow.status);
  const published =
    versions.items.find(({ id }) => id === workflow.publishedVersionId) ?? null;
  const editor = editorStart(versions.items);
  const automationName = (id: string) =>
    automations.items.find((automation) => automation.id === id)?.name ?? null;
  const startingAutomations = automations.items.filter(
    (automation) =>
      automation.status !== "archived" &&
      automation.action.workflow?.workflowId === workflowId,
  );

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className={muted}>
            <Link href={`${projectPath}/workflows`} className="underline">
              Workflows
            </Link>
          </p>
          <h1 className="text-2xl font-semibold">
            {workflow.name}
            <span
              className={`ml-2 rounded-full px-2 py-0.5 align-middle text-xs font-medium ${status.classes}`}
            >
              {status.label}
            </span>
          </h1>
          {workflow.description ? (
            <p className={`mt-1 ${muted}`}>{workflow.description}</p>
          ) : null}
          <p className={`mt-1 ${muted}`}>
            {published
              ? `Runs start version ${published.number}, published ${formatTime(published.publishedAt)}.`
              : "Nothing is published yet: save a version and publish it to run it."}{" "}
            {startingAutomations.length
              ? `Started by ${startingAutomations.map(({ name }) => name).join(", ")}.`
              : "No automation starts it."}
          </p>
        </div>
        {active ? (
          <ActionButton
            action={archiveWorkflowAction.bind(null, {
              ...ref,
              version: workflow.version,
            })}
            label="Archive"
            pendingLabel="Archiving…"
            confirmText={`Archive ${workflow.name}? It can't be started again (its runs carry on), and its own service account is disabled.`}
          />
        ) : null}
      </div>

      {active && published ? (
        <section className={section}>
          <h2 className="text-lg font-medium">Start a run</h2>
          <p className={muted}>
            Runs version {published.number} now. Approvals go to the
            project&apos;s approvers.
          </p>
          <StartRunForm
            action={startRunAction.bind(null, ref)}
            inputs={inputsTemplate(inputNamesOf(published.definition))}
            serviceAccounts={runnableServiceAccounts(
              accounts.items,
              grants.items,
            ).map(({ id, name }) => ({ id, name }))}
            repositories={repositoryChoices(links.items)}
          />
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Runs</h2>
        {runs.items.length === 0 ? (
          <p className={muted}>No runs yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="py-1 font-normal">Run</th>
                <th className="py-1 font-normal">Status</th>
                <th className="py-1 font-normal">Now at</th>
                <th className="py-1 font-normal">Started by</th>
                <th className="py-1 font-normal">Version</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {runs.items.map((run) => {
                const runStatus = workflowRunStatus(run.status);
                return (
                  <tr key={run.id}>
                    <td className="py-1.5">
                      <Link
                        href={`${path}/runs/${run.id}`}
                        className="hover:underline"
                      >
                        {formatTime(run.createdAt)}
                      </Link>
                    </td>
                    <td>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${runStatus.classes}`}
                      >
                        {runStatus.label}
                      </span>
                    </td>
                    <td className="font-mono text-xs">
                      {run.currentStep ?? "—"}
                    </td>
                    <td>
                      {startedByText(run, {
                        automation: run.automationId
                          ? automationName(run.automationId)
                          : null,
                      })}
                    </td>
                    <td>{run.workflowVersionNumber}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Versions</h2>
        {versions.items.length === 0 ? (
          <p className={muted}>No versions yet: write the first below.</p>
        ) : (
          <ul className="space-y-2">
            {[...versions.items]
              .sort((a, b) => b.number - a.number)
              .map((version) => {
                const versionStatus = workflowVersionStatus(version.status);
                return (
                  <li
                    key={version.id}
                    className="rounded-md border border-zinc-200 p-3 text-sm dark:border-zinc-800"
                  >
                    <details open={version.id === workflow.publishedVersionId}>
                      <summary className="cursor-pointer">
                        Version {version.number}
                        <span
                          className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${versionStatus.classes}`}
                        >
                          {versionStatus.label}
                        </span>
                        <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">
                          {formatTime(version.updatedAt)}
                        </span>
                      </summary>
                      <div className="mt-3 grid gap-4 lg:grid-cols-2">
                        <StepList
                          definitionText={definitionText(version.definition)}
                        />
                        <pre className="max-h-96 overflow-auto rounded bg-zinc-50 p-2 text-xs dark:bg-zinc-900">
                          {definitionText(version.definition)}
                        </pre>
                      </div>
                    </details>
                    {version.status === "draft" && active ? (
                      <div className="mt-2">
                        <ActionButton
                          action={publishVersionAction.bind(null, {
                            ...ref,
                            versionId: version.id,
                            version: version.version,
                          })}
                          label={`Publish version ${version.number}`}
                          pendingLabel="Publishing…"
                          confirmText={`Publish version ${version.number}? Runs started from now on use it.`}
                          primary
                        />
                      </div>
                    ) : null}
                  </li>
                );
              })}
          </ul>
        )}
      </section>

      {active ? (
        <section className={section}>
          <h2 className="text-lg font-medium">
            {editor.draft
              ? `Change draft version ${editor.draft.number}`
              : versions.items.length
                ? "Write the next version"
                : "Write the first version"}
          </h2>
          <p className={muted}>
            {editor.draft
              ? "A draft changes in place until it's published."
              : versions.items.length
                ? "Versions never change once published: this starts from the latest."
                : "It starts from an example: an approval, then the end."}{" "}
            Kairos checks it when it&apos;s saved: every step it names exists
            and is reached, and the fields it uses are known.
          </p>
          <DefinitionEditor
            key={
              editor.draft
                ? `${editor.draft.id}:${editor.draft.version}`
                : `next:${versions.items.length}`
            }
            action={saveDefinitionAction.bind(null, {
              ...ref,
              draftId: editor.draft?.id ?? null,
              draftVersion: editor.draft?.version ?? null,
            })}
            initial={definitionText(editor.definition)}
            agents={agents.items
              .filter(
                (agent) => agent.status === "active" && agent.latestVersionId,
              )
              .map(({ id, name }) => ({ id, name }))}
            templates={templates.items
              .filter((template) => template.status === "active")
              .map(({ id, name }) => ({ id, name }))}
            events={events}
            isDraft={editor.draft !== null}
          />
        </section>
      ) : null}

      {active ? (
        <section className={section}>
          <h2 className="text-lg font-medium">Details</h2>
          <WorkflowDetailsForm
            action={updateWorkflowAction.bind(null, {
              ...ref,
              version: workflow.version,
            })}
            name={workflow.name}
            description={workflow.description}
          />
        </section>
      ) : null}
    </div>
  );
}
