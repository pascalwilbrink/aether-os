import Link from "next/link";
import { Suspense } from "react";

import { getPlan } from "@/lib/api/archeion";
import { applicationOfPlan, type PlanApplication } from "@/lib/api/initium";
import { listServiceAccounts } from "@/lib/api/pistis";
import { listInstallations, listRepositories } from "@/lib/api/proxenos";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import {
  APPLICATION_LABEL,
  planHasProject,
  planHasSetup,
  repositoryNameFor,
  stepLabel,
  stepName,
} from "@/lib/kits";
import { orgPath, orNotFound, orNull } from "@/lib/pages";

import { ActionButton } from "../../../../../components/action-button";
import {
  Card,
  Loading,
  PageHeader,
  Section,
} from "../../../../../components/ui";
import { applyPlanAction, resumeApplicationAction } from "../../actions";
import { ApplyForm } from "./apply-form";

type Props = PageProps<"/orgs/[organizationId]/catalog/plans/[planId]">;

/**
 * A provisioning plan (Archeion): the steps it would take and the files
 * its setup task would write. Not applied yet: **Apply** (Initium, with the
 * person's token), choosing the service account its setup task runs as and
 * a repository to link to its project. Applied: each step's state, a
 * stopped one's reason and **Resume**, and links to what it made.
 */
export default function PlanPage({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId, planId } = await params;
  const path = orgPath(organizationId, `/catalog/plans/${planId}`);
  const session = await requireAdmin(organizationId, path);
  const token = session.accessToken;
  const plan = await orNotFound(getPlan(token, organizationId, planId));
  const application = await applicationOfPlan(token, organizationId, planId);
  const [accounts, repositories, installations] = application
    ? [[], [], []]
    : await Promise.all([
        planHasSetup(plan)
          ? listServiceAccounts(token, organizationId)
          : Promise.resolve([]),
        planHasProject(plan)
          ? orNull(listRepositories(token, organizationId)).then((r) => r ?? [])
          : Promise.resolve([]),
        planHasProject(plan)
          ? orNull(listInstallations(token, organizationId)).then((r) =>
              (r ?? []).filter(
                (installation) =>
                  installation.status === "active" &&
                  installation.account.type === "Organization",
              ),
            )
          : Promise.resolve([]),
      ]);
  const progress = new Map(
    application?.steps.map((step) => [step.key, step]) ?? [],
  );
  const title = plan.source.displayName ?? plan.source.name;

  return (
    <div className="space-y-8">
      <PageHeader
        title={`${title} v${plan.source.version}`}
        description={
          application
            ? `Applied: ${APPLICATION_LABEL[application.status].toLowerCase()}.`
            : "A plan: nothing is made until it's applied."
        }
        back={{
          href: orgPath(organizationId, "/catalog"),
          label: "Templates & kits",
        }}
      />

      <Section title="Steps">
        <Card>
          <ol className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            {(application?.steps ?? plan.steps).map((step) => {
              const planned = plan.steps.find((s) => s.key === step.key);
              const state = progress.get(step.key);
              return (
                <li
                  key={step.key}
                  className="flex justify-between gap-4 py-2.5"
                >
                  <span>
                    <span className="font-medium">{stepLabel(step)}</span>
                    {planned && stepName(planned.request) ? (
                      <span className="ml-2 text-zinc-500">
                        {stepName(planned.request)}
                      </span>
                    ) : null}
                    {state?.error ? (
                      <span className="block text-red-700 dark:text-red-300">
                        {state.error.detail} ({state.error.code})
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-zinc-500">
                    {state ? (
                      state.status
                    ) : (
                      <span className="font-mono">{step.key}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </Card>
      </Section>

      {plan.files.length > 0 ? (
        <Section title={`Files the setup task writes (${plan.files.length})`}>
          <Card>
            <ul className="space-y-1 font-mono text-xs">
              {plan.files.slice(0, 200).map((file) => (
                <li key={file.path} className="flex justify-between gap-4">
                  <span>{file.path}</span>
                  <span className="text-zinc-500">{file.sizeBytes} B</span>
                </li>
              ))}
            </ul>
            {plan.files.length > 200 ? (
              <p className="mt-2 text-xs text-zinc-500">
                And {plan.files.length - 200} more.
              </p>
            ) : null}
          </Card>
        </Section>
      ) : null}

      {application ? (
        <Outcome
          organizationId={organizationId}
          planId={planId}
          application={application}
        />
      ) : (
        <Section title="Apply">
          <Card>
            <ApplyForm
              action={applyPlanAction.bind(null, organizationId, planId)}
              accounts={
                planHasSetup(plan)
                  ? accounts
                      .filter((account) => account.status === "active")
                      .map((account) => ({
                        id: account.id,
                        name: account.name,
                      }))
                  : null
              }
              repositories={
                planHasProject(plan)
                  ? repositories.map((repository) => ({
                      id: repository.id,
                      name: repository.fullName,
                    }))
                  : null
              }
              installations={installations.map((installation) => ({
                id: installation.id,
                name: installation.account.login,
              }))}
              defaultName={repositoryNameFor(plan)}
            />
          </Card>
        </Section>
      )}
    </div>
  );
}

function Outcome({
  organizationId,
  planId,
  application,
}: {
  organizationId: string;
  planId: string;
  application: PlanApplication;
}) {
  const { projectId, taskId } = application;
  return (
    <Section title="What it made">
      <Card>
        <div className="space-y-3 text-sm">
          {projectId ? (
            <p>
              <Link
                href={orgPath(organizationId, `/projects/${projectId}`)}
                className="text-violet-600 hover:text-violet-500 dark:text-violet-400"
              >
                The project
              </Link>
              {taskId ? (
                <>
                  {" · "}
                  <a
                    href={`${config.irisUrl}/orgs/${organizationId}/projects/${projectId}/tasks/${taskId}`}
                    className="text-violet-600 hover:text-violet-500 dark:text-violet-400"
                  >
                    Its setup task in Iris
                  </a>
                </>
              ) : null}
            </p>
          ) : (
            <p className="text-zinc-500">No project yet.</p>
          )}
          {application.status === "stopped" ? (
            <ActionButton
              action={resumeApplicationAction.bind(
                null,
                organizationId,
                planId,
                application.id,
              )}
              label="Resume"
              pendingLabel="Resuming…"
            />
          ) : null}
        </div>
      </Card>
    </Section>
  );
}
