import Link from "next/link";
import { Suspense } from "react";

import { listAgents } from "@/lib/api/agora";
import { scaffoldChoices } from "@/lib/api/archeion";
import { listTaskTemplates } from "@/lib/api/hephaestus";
import { ApiError } from "@/lib/api/http";
import { listServiceAccounts } from "@/lib/api/pistis";
import { listProjectMemberships } from "@/lib/api/polis";
import { listRepositoryLinks, orUnavailable } from "@/lib/api/proxenos";
import { listKnowledgeItems } from "@/lib/api/seshat";
import { requireOrganization } from "@/lib/auth/current";
import { taskDraftParam } from "@/lib/copilot";
import { repositoryChoices } from "@/lib/github";
import { runnableServiceAccounts } from "@/lib/members";

import { NewTaskForm } from "../../new-task-form";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/tasks/new">;

/** A new task in a project: from one of its templates, or written here. */
export default function NewTaskPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <NewTask {...props} />
    </Suspense>
  );
}

/** Reading members needs `member:read` (every organization role has it); without it, less to show. */
const orEmpty = <T,>(
  promise: Promise<{ items: T[]; nextCursor: string | null }>,
) =>
  promise.catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 403)
      return { items: [] as T[], nextCursor: null };
    throw error;
  });

async function NewTask({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const { draft } = await searchParams;
  const path = `/orgs/${organizationId}/projects/${projectId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${path}/tasks/new`,
  );
  const [
    agents,
    templates,
    serviceAccounts,
    grants,
    links,
    knowledge,
    scaffolds,
  ] = await Promise.all([
    listAgents(token, organizationId),
    listTaskTemplates(token, organizationId, projectId),
    orEmpty(listServiceAccounts(token, organizationId)),
    listProjectMemberships(token, organizationId, projectId),
    orUnavailable(listRepositoryLinks(token, organizationId, projectId)),
    // What a new task can pin (Seshat); none when Seshat doesn't answer.
    orUnavailable(
      listKnowledgeItems(token, organizationId, projectId, {
        status: "accepted",
      }),
    ),
    // What a task can be scaffolded from (Archeion); none when it doesn't answer.
    scaffoldChoices(token, organizationId),
  ]);
  const runnable = agents.items.filter(
    (agent) => agent.status === "active" && agent.latestVersionId,
  );
  // Only service accounts with a role here can run its tasks.
  const accounts = runnableServiceAccounts(serviceAccounts.items, grants.items);

  return (
    <div className="space-y-10">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={path} className="underline">
            Tasks
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">New task</h1>
      </div>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-medium">From a template</h2>
          <Link href={`${path}/templates/new`} className="text-sm underline">
            New template
          </Link>
        </div>
        {templates.items.filter((t) => t.status === "active").length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No templates for this project yet.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
            {templates.items
              .filter((template) => template.status === "active")
              .map((template) => (
                <li
                  key={template.id}
                  className="flex items-baseline justify-between py-2"
                >
                  <div>
                    <Link
                      href={`${path}/templates/${template.id}`}
                      className="font-medium hover:underline"
                    >
                      {template.name}
                    </Link>
                    <span className="ml-2 text-xs text-zinc-500">
                      {template.projectId ? "this project" : "organization"} · v
                      {template.latestVersion}
                    </span>
                    {template.description ? (
                      <p className="text-zinc-600 dark:text-zinc-400">
                        {template.description}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Written here</h2>
        <NewTaskForm
          key={typeof draft === "string" ? draft : ""}
          initial={taskDraftParam(draft)}
          project={{ organizationId, projectId }}
          agents={runnable.map(({ id, name }) => ({ id, name }))}
          serviceAccounts={accounts.map(({ id, name }) => ({ id, name }))}
          repositories={repositoryChoices(links.items)}
          knowledge={knowledge.items.map(({ id, title, type }) => ({
            id,
            title,
            type,
          }))}
          scaffolds={scaffolds}
          idempotencyKey={crypto.randomUUID()}
        />
      </section>
    </div>
  );
}
