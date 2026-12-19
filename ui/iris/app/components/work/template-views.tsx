import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionButton } from "@aether-os/harmonia";
import { getWorkTemplate, listWorkTemplates } from "@/lib/api/ergon";
import { orUnavailable } from "@/lib/api/http";
import { listProjects } from "@/lib/api/polis";
import {
  assigneeName,
  partRowsOf,
  priorityLabel,
  templateFieldsOf,
  templatePath,
  workTypeLabel,
  type WorkScope,
  type WorkTemplate,
} from "@/lib/work";

import { archiveWorkTemplateAction } from "./actions";
import { loadAssignees } from "./assignees";
import { FromTemplateForm, TemplateForm } from "./queue-template-forms";
import { assigneeGroups, WorkCrumbs } from "./queue-views";
import { BriefList } from "./work-item-view";

const whose = (template: WorkTemplate) =>
  template.projectId ? "This project's" : "The organization's";

/**
 * The templates of work a scope can use: in a project, its own and the
 * organization's; outside any, the organization's. Active ones, or the
 * archived ones (`archived`), and a form for a new one of the scope.
 */
export async function TemplateList({
  token,
  scope,
  archived,
  crumbs,
}: {
  token: string;
  scope: WorkScope;
  archived: boolean;
  crumbs: { href: string; label: string }[];
}) {
  const [templates, assignees] = await Promise.all([
    orUnavailable(
      listWorkTemplates(
        token,
        scope.organizationId,
        scope.projectId,
        archived ? "archived" : "active",
      ),
    ),
    loadAssignees(token, scope.organizationId),
  ]);
  const path = templatePath(scope);
  return (
    <div className="space-y-10">
      <div>
        <WorkCrumbs scope={scope} crumbs={crumbs} />
        <h1 className="text-3xl font-bold tracking-tight">Templates of work</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Kinds of work made again and again, such as an incident or a release:
          the work, its parts, and who is responsible for each, made in one go.
          {scope.projectId
            ? " The organization's templates can be used in every project."
            : " These can be used in every project too."}
        </p>
      </div>
      <section className="space-y-3">
        <p className="text-sm">
          {archived ? (
            <Link href={path} className="underline">
              Show the active ones
            </Link>
          ) : (
            <Link href={`${path}?show=archived`} className="underline">
              Show the archived ones
            </Link>
          )}
        </p>
        {templates.unavailable ? (
          <p className="text-sm text-amber-700 dark:text-amber-300">
            Templates can&apos;t be shown right now (Ergon isn&apos;t
            answering).
          </p>
        ) : templates.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {archived ? "None archived." : "No templates yet."}
          </p>
        ) : (
          <ul className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:bg-panel dark:divide-zinc-800 dark:border-zinc-800">
            {templates.items.map((template) => (
              <li key={template.id} className="space-y-1 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3">
                  <Link
                    href={templatePath(scope, template.id)}
                    className="font-medium hover:underline"
                  >
                    {template.name}
                  </Link>
                  <span className="text-xs text-zinc-500">
                    {whose(template)} · {workTypeLabel(template.content.type)}
                    {template.content.parts?.length
                      ? ` · ${template.content.parts.length} part${template.content.parts.length === 1 ? "" : "s"}`
                      : ""}
                    {template.content.responsible
                      ? ` · ${assigneeName(template.content.responsible, assignees.names)} responsible`
                      : ""}
                  </span>
                </div>
                {template.description ? (
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {template.description}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="font-medium">New template</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {scope.projectId
            ? "A template of this project, for its work only."
            : "A template of the organization, for every project and for work outside any."}
        </p>
        <TemplateForm
          scope={scope}
          groups={assigneeGroups(assignees).everyone}
        />
      </section>
    </div>
  );
}

/**
 * A template: the work it makes and its parts, making work from it, and
 * changing or archiving it. A project's template opens in its project.
 */
export async function TemplateView({
  token,
  scope,
  templateId,
  crumbs,
}: {
  token: string;
  scope: WorkScope;
  templateId: string;
  crumbs: { href: string; label: string }[];
}) {
  const template = await getWorkTemplate(
    token,
    scope.organizationId,
    templateId,
  );
  if (template.projectId && template.projectId !== scope.projectId)
    redirect(
      templatePath(
        {
          organizationId: scope.organizationId,
          projectId: template.projectId,
        },
        template.id,
      ),
    );
  const [assignees, projects] = await Promise.all([
    loadAssignees(token, scope.organizationId),
    scope.projectId
      ? Promise.resolve({ items: [], unavailable: false })
      : orUnavailable(listProjects(token, scope.organizationId)),
  ]);
  const { content } = template;
  const active = template.status === "active";
  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <WorkCrumbs
          scope={scope}
          crumbs={crumbs}
          extra={[{ href: templatePath(scope), label: "Templates" }]}
        />
        <h1 className="text-3xl font-bold tracking-tight">{template.name}</h1>
        <p className="text-xs text-zinc-500">
          {whose(template)} template
          {active ? "" : " · archived"} · changed {template.version - 1} time
          {template.version === 2 ? "" : "s"}
        </p>
        {template.description ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {template.description}
          </p>
        ) : null}
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">The work it makes</h2>
        <p className="text-sm">
          <strong>{content.title}</strong>{" "}
          <span className="text-xs text-zinc-500">
            {workTypeLabel(content.type)} ·{" "}
            {priorityLabel(content.priority ?? "medium")}
            {content.needsReview ? " · needs a review" : ""} · responsible:{" "}
            {content.responsible
              ? assigneeName(content.responsible, assignees.names)
              : "no one yet"}
          </span>
        </p>
        {content.description ? (
          <p className="whitespace-pre-wrap text-sm">{content.description}</p>
        ) : null}
        {content.expectedOutcome ? (
          <div>
            <h3 className="text-sm font-medium">Expected outcome</h3>
            <p className="whitespace-pre-wrap text-sm">
              {content.expectedOutcome}
            </p>
          </div>
        ) : null}
        <BriefList title="Requirements" items={content.requirements ?? []} />
        <BriefList title="Constraints" items={content.constraints ?? []} />
        <BriefList
          title="Acceptance criteria"
          items={content.acceptanceCriteria ?? []}
        />
        {content.parts?.length ? (
          <div>
            <h3 className="text-sm font-medium">Parts</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
              {content.parts.map((part, index) => (
                <li key={index}>
                  {part.title}{" "}
                  <span className="text-xs text-zinc-500">
                    {workTypeLabel(part.type)} ·{" "}
                    {part.responsible
                      ? assigneeName(part.responsible, assignees.names)
                      : "no one yet"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {active ? (
        <section className="space-y-3">
          <h2 className="font-medium">Make work from it</h2>
          <FromTemplateForm
            scope={scope}
            templateId={templateId}
            projects={
              scope.projectId
                ? undefined
                : projects.items
                    .filter((project) => project.status === "active")
                    .map((project) => ({
                      value: project.id,
                      label: project.name,
                    }))
            }
          />
        </section>
      ) : null}

      {active ? (
        <section className="space-y-3">
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">
              Change the template
            </summary>
            <p className="mt-2 text-xs text-zinc-500">
              Work already made from it stays as it was made.
            </p>
            <div className="mt-3">
              <TemplateForm
                scope={scope}
                template={{
                  templateId,
                  version: template.version,
                  fields: templateFieldsOf(template),
                  parts: partRowsOf(content.parts),
                }}
                groups={assigneeGroups(assignees).everyone}
              />
            </div>
          </details>
          <ActionButton
            action={archiveWorkTemplateAction.bind(null, {
              ...scope,
              templateId,
            })}
            label="Archive"
            pendingLabel="Archiving…"
            confirm="Archive this template? No more work can be made from it."
          />
        </section>
      ) : null}
    </div>
  );
}
