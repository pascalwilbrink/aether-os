import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { BudgetForm, BudgetMeter } from "@/app/components/budget";
import { getProject } from "@/lib/api/polis";
import {
  listRepositories,
  listRepositoryLinks,
  orUnavailable,
} from "@/lib/api/proxenos";
import { getProjectBudget } from "@/lib/api/pylon";
import { requireOrganization } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { linkableRepositories } from "@/lib/github";
import { setProjectBudgetAction, unlinkRepositoryAction } from "../actions";
import { LinkRepositoryForm } from "../link-repository-form";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/settings">;

/** A project's settings: its repositories, its budget, and where its roles and policies are. */
export default function ProjectSettingsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Settings {...props} />
    </Suspense>
  );
}

async function Settings({ params }: Props) {
  const { organizationId, projectId } = await params;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/projects/${projectId}/settings`,
  );
  // Where GitHub is connected: Atlas, by owners and admins.
  const integrationsUrl = `${config.atlasUrl}/orgs/${organizationId}/integrations`;
  const [project, links, repositories, budget] = await Promise.all([
    getProject(token, organizationId, projectId),
    orUnavailable(listRepositoryLinks(token, organizationId, projectId)),
    orUnavailable(listRepositories(token, organizationId)),
    getProjectBudget(token, organizationId, projectId),
  ]);
  const linkable = linkableRepositories(repositories.items, links.items);

  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <section id="repositories" className="space-y-3">
        <div>
          <h2 className="font-medium">Repositories</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Repositories this project&apos;s tasks can work in: the agent
            commits in a copy, and its work arrives as a pull request. They come
            from the organization&apos;s{" "}
            <a href={integrationsUrl} className="underline">
              GitHub
            </a>{" "}
            connection, which its owners and admins manage in Atlas.
          </p>
        </div>
        {links.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Repositories can&apos;t be shown right now (Proxenos isn&apos;t
            answering, or no GitHub App is set up yet).
          </p>
        ) : (
          <>
            {links.items.length === 0 ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                No repositories linked yet.
              </p>
            ) : (
              <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                {links.items.map((link) => (
                  <li
                    key={link.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                  >
                    <div>
                      <span className="font-medium">
                        {link.repository.fullName}
                      </span>{" "}
                      <span className="text-xs text-zinc-500">
                        pull requests into{" "}
                        <span className="font-mono">
                          {link.repository.defaultBranch}
                        </span>
                      </span>
                    </div>
                    <ActionButton
                      action={unlinkRepositoryAction.bind(null, {
                        organizationId,
                        projectId,
                        linkId: link.id,
                      })}
                      label="Unlink"
                      pendingLabel="Unlinking…"
                      confirmText={`Unlink ${link.repository.fullName} from ${project.name}? New tasks can't use it; tasks already running keep their copy.`}
                    />
                  </li>
                ))}
              </ul>
            )}
            <LinkRepositoryForm
              project={{ organizationId, projectId }}
              repositories={linkable.map(({ id, fullName }) => ({
                id,
                name: fullName,
              }))}
              connectHref={integrationsUrl}
              unavailable={repositories.unavailable}
            />
          </>
        )}
      </section>

      <section id="access" className="space-y-1">
        <h2 className="font-medium">Access</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Who has a role in this project is managed in Atlas by the
          organization&apos;s owners and admins (who are admins here already). A
          task runs as a service account with a role here.{" "}
          <a
            href={`${config.atlasUrl}/orgs/${organizationId}/projects/${projectId}`}
            className="underline"
          >
            Roles in this project
          </a>
        </p>
      </section>

      <section id="budget" className="space-y-3">
        <div>
          <h2 className="font-medium">Budget</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            What this project&apos;s model calls cost this month; at its limit,
            its tasks pause until it&apos;s raised or the next month starts. The
            organization has{" "}
            <a
              href={`${config.atlasUrl}/orgs/${organizationId}/models`}
              className="underline"
            >
              a budget
            </a>{" "}
            too.
          </p>
        </div>
        <BudgetMeter budget={budget} />
        <BudgetForm
          budget={budget}
          action={setProjectBudgetAction.bind(null, {
            organizationId,
            projectId,
          })}
        />
      </section>

      <section id="policies" className="space-y-1">
        <h2 className="font-medium">Policies</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Every run in this project is checked by the organization&apos;s policy
          sets and{" "}
          <Link
            href={`/orgs/${organizationId}/policies?project=${projectId}`}
            className="underline"
          >
            this project&apos;s
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
