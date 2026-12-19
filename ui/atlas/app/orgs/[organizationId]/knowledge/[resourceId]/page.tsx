import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import {
  ActionButton,
  BackLink,
  BookIcon,
  buttonClass,
  cardClass,
  DataTable,
  DetailHeader,
  DetailSkeleton,
  Empty,
  Facts,
  Panel,
  Pill,
  SectionNav,
  shortDate,
  tintOf,
} from "@aether-os/harmonia";
import { Markdown } from "@aether-os/harmonia/markdown";

import { listAgents } from "@/lib/api/agora";
import {
  diffKnowledgeVersions,
  getKnowledgeResource,
  getKnowledgeVersion,
  listKnowledgeAudit,
  listKnowledgeReviews,
  listKnowledgeVersions,
  type KnowledgeResource,
  type KnowledgeReview,
  type KnowledgeVersionSummary,
} from "@/lib/api/episteme";
import { listOrganizationUsers, listServiceAccounts } from "@/lib/api/pistis";
import {
  listDepartments,
  listPersons,
  listProjects,
  listTeams,
} from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import {
  actorName,
  approvedOf,
  auditSentence,
  diffLines,
  mayDo,
  ownedBy,
  personsOfUser,
  RESOURCE_STATUS,
  scopeGroups,
  shownVersion,
  typeLabel,
  VERSION_STATE,
} from "@/lib/knowledge";
import { orgPath, orNotFound } from "@/lib/pages";

import {
  archiveResourceAction,
  decideVersionAction,
  deleteResourceAction,
  publishVersionAction,
  restoreVersionAction,
  setScopesAction,
  setStewardsAction,
  submitVersionAction,
  updateDetailsAction,
  withdrawVersionAction,
} from "../actions";
import {
  ArchiveForm,
  DetailsForm,
  ScopesForm,
  StewardsForm,
} from "./resource-forms";
import { DecisionForm, SubmitForm } from "./version-forms";

type Props = PageProps<"/orgs/[organizationId]/knowledge/[resourceId]">;

/**
 * A knowledge resource (Episteme): what has to happen next, then its
 * sections beside each other: what it says (`?version=`, compared with
 * another with `?against=`), its versions, where it applies and who answers
 * for it, its history, and its settings.
 */
export default function ResourcePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the resource" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** What only adds names: the page works without it. */
const optional = <T,>(promise: Promise<T[]>): Promise<T[]> =>
  promise.catch((error: unknown) => {
    unstable_rethrow(error);
    return [];
  });

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, resourceId } = await params;
  const { version: asked, against } = await searchParams;
  const base = orgPath(organizationId, `/knowledge/${resourceId}`);
  const { accessToken: token, sub } = await requireAdmin(organizationId, base);
  const resource = await orNotFound(
    getKnowledgeResource(token, organizationId, resourceId),
  );
  const [
    versions,
    audit,
    persons,
    departments,
    teams,
    projects,
    users,
    accounts,
    agents,
  ] = await Promise.all([
    listKnowledgeVersions(token, organizationId, resourceId),
    listKnowledgeAudit(token, organizationId, resourceId),
    listPersons(token, organizationId),
    listDepartments(token, organizationId),
    listTeams(token, organizationId),
    listProjects(token, organizationId),
    optional(listOrganizationUsers(token, organizationId)),
    optional(listServiceAccounts(token, organizationId)),
    optional(listAgents(token, organizationId)),
  ]);

  const shown = shownVersion(versions, asked, resource);
  const older = versions.find((v) => v.id === against && v.id !== shown?.id);
  const pending = resource.openVersion ?? approvedOf(versions);
  const [version, diff, reviews, pendingReviews] = await Promise.all([
    shown && !older
      ? getKnowledgeVersion(token, organizationId, resourceId, shown.id)
      : null,
    shown && older
      ? diffKnowledgeVersions(
          token,
          organizationId,
          resourceId,
          shown.id,
          older.id,
        )
      : null,
    shown
      ? listKnowledgeReviews(token, organizationId, resourceId, shown.id)
      : [],
    pending && pending.id !== shown?.id
      ? listKnowledgeReviews(token, organizationId, resourceId, pending.id)
      : null,
  ]);

  const names = new Map<string, string>([
    ...agents.map((agent) => [agent.id, agent.name] as const),
    ...accounts.map((account) => [account.id, account.name] as const),
    ...users.map((user) => [user.id, user.displayName] as const),
  ]);
  const me = personsOfUser(persons, sub);
  const archived = resource.status === "archived";
  const status = RESOURCE_STATUS[resource.status];
  const people = persons.map((p) => ({
    id: p.id,
    name: p.name,
    signedUp: p.userId !== null,
  }));

  return (
    <div className="space-y-8">
      <BackLink
        href={orgPath(organizationId, "/knowledge")}
        label="Knowledge resources"
      />
      <DetailHeader
        Icon={BookIcon}
        tint={tintOf(resource.id)}
        name={resource.title}
        status={archived ? "archived" : "active"}
        badge={
          <Pill tone={status.tone} hint={status.hint}>
            {status.label}
          </Pill>
        }
        description={resource.description ?? ""}
        meta={[
          typeLabel(resource.knowledgeType),
          ownedBy(resource, departments, projects),
          ...resource.tags,
        ]}
        action={
          !archived && !pending ? (
            <Link href={`${base}/edit`} className={buttonClass}>
              Write a new version
            </Link>
          ) : null
        }
      />

      {pending && !archived ? (
        <NextStep
          organizationId={organizationId}
          resource={resource}
          version={pending}
          reviews={pendingReviews ?? reviews}
          may={mayDo(resource, pending, sub, me)}
          approvers={resource.stewards
            .filter((s) => s.role === "approver")
            .map(
              (s) =>
                persons.find((p) => p.id === s.personId)?.name ??
                "Deleted person",
            )}
          names={names}
          base={base}
          showing={shown?.id === pending.id}
        />
      ) : null}

      <SectionNav
        label="Resource sections"
        sections={[
          {
            key: "content",
            label: "Content",
            content: shown ? (
              <>
                <Panel
                  title={
                    older
                      ? `Version ${older.number} compared with version ${shown.number}`
                      : `Version ${shown.number}`
                  }
                  description={`${shown.changeSummary ? `${shown.changeSummary} · ` : ""}${actorName(shown.authoredBy, names)}, ${shortDate(shown.updatedAt)}`}
                  aside={
                    <Pill tone={VERSION_STATE[shown.state].tone}>
                      {VERSION_STATE[shown.state].label}
                    </Pill>
                  }
                >
                  <div className="border-t border-zinc-200 px-6 py-6 dark:border-zinc-800">
                    {diff ? (
                      <Diff text={diff.diff} />
                    ) : (
                      <Markdown>{version?.content ?? ""}</Markdown>
                    )}
                  </div>
                </Panel>
                <Indexing version={shown} />
                {reviews.length > 0 ? (
                  <Reviews reviews={reviews} names={names} />
                ) : null}
              </>
            ) : null,
          },
          {
            key: "versions",
            label: "Versions",
            content: (
              <Versions
                organizationId={organizationId}
                resource={resource}
                versions={versions}
                names={names}
                base={base}
              />
            ),
          },
          {
            key: "people",
            label: "Responsibility",
            content: (
              <FormPanel
                title="Who answers for it"
                description="Owners and maintainers may edit its drafts. Without approvers, any owner or admin of the organization may approve."
                disabled={archived}
              >
                <StewardsForm
                  key={resource.version}
                  action={setStewardsAction.bind(
                    null,
                    organizationId,
                    resourceId,
                    resource.version,
                  )}
                  stewards={resource.stewards}
                  persons={people}
                />
              </FormPanel>
            ),
          },
          {
            key: "scope",
            label: "Where it applies",
            content: (
              <FormPanel
                title="Where it applies"
                description={`Check none when it applies everywhere in ${resource.projectId || resource.departmentId ? ownedBy(resource, departments, projects) : "the organization"}. This says where it matters, not who may read it.`}
                disabled={archived}
              >
                <ScopesForm
                  key={resource.version}
                  action={setScopesAction.bind(
                    null,
                    organizationId,
                    resourceId,
                    resource.version,
                  )}
                  groups={scopeGroups(
                    resource.scopes,
                    departments,
                    teams,
                    projects,
                  )}
                  chosen={resource.scopes.map(
                    ({ type, id }) => `${type}:${id}`,
                  )}
                />
              </FormPanel>
            ),
          },
          {
            key: "history",
            label: "History",
            content: (
              <Panel
                title="History"
                description="Everything that happened to it, newest first."
              >
                {audit.length === 0 ? (
                  <Empty>Nothing yet.</Empty>
                ) : (
                  <ul className="divide-y divide-zinc-200 border-t border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
                    {audit.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex justify-between gap-4 px-6 py-3"
                      >
                        <span className="min-w-0">
                          {auditSentence(entry, names, versions)}
                          {entry.reason ? (
                            <span className="block text-zinc-500">
                              {entry.reason}
                            </span>
                          ) : null}
                        </span>
                        <time
                          dateTime={entry.occurredAt}
                          className="shrink-0 text-zinc-500"
                        >
                          {shortDate(entry.occurredAt)}
                        </time>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            ),
          },
          {
            key: "settings",
            label: "Settings",
            content: (
              <>
                <FormPanel
                  title="Details"
                  description="Changed right away, without a new version or a review."
                  disabled={archived}
                >
                  <DetailsForm
                    key={resource.version}
                    action={updateDetailsAction.bind(
                      null,
                      organizationId,
                      resourceId,
                      resource.version,
                    )}
                    initial={{
                      title: resource.title,
                      description: resource.description ?? "",
                      tags: resource.tags.join(", "),
                    }}
                  />
                </FormPanel>
                {archived ? null : resource.status === "draft" ? (
                  <FormPanel
                    title="Delete"
                    description="It was never published, so it can be deleted, with its drafts."
                  >
                    <ActionButton
                      action={deleteResourceAction.bind(
                        null,
                        organizationId,
                        resourceId,
                        resource.version,
                      )}
                      label="Delete"
                      pendingLabel="Deleting…"
                      confirm={`Delete "${resource.title}" and its drafts? This can't be undone.`}
                      variant="danger"
                    />
                  </FormPanel>
                ) : (
                  <FormPanel
                    title="Archive"
                    description="Withdraws it from use: agents no longer find it. It stays here for the record, and can't be brought back."
                  >
                    <ArchiveForm
                      action={archiveResourceAction.bind(
                        null,
                        organizationId,
                        resourceId,
                        resource.version,
                      )}
                    />
                  </FormPanel>
                )}
              </>
            ),
          },
        ]}
      />
    </div>
  );
}

function FormPanel({
  title,
  description,
  disabled = false,
  children,
}: {
  title: string;
  description: string;
  /** An archived resource takes no changes. */
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Panel title={title} description={description}>
      <fieldset disabled={disabled} className="px-6 pb-6 disabled:opacity-60">
        {children}
      </fieldset>
    </Panel>
  );
}

/** Where the version being worked on is, and what to do with it. */
function NextStep({
  organizationId,
  resource,
  version,
  reviews,
  may,
  approvers,
  names,
  base,
  showing,
}: {
  organizationId: string;
  resource: KnowledgeResource;
  version: KnowledgeVersionSummary;
  reviews: KnowledgeReview[];
  may: { edit: boolean; approve: boolean };
  approvers: string[];
  names: ReadonlyMap<string, string>;
  base: string;
  /** Its text is on the page already. */
  showing: boolean;
}) {
  const bound = [null, organizationId, resource.id, version.id] as const;
  const last = [...reviews].sort((a, b) => b.round - a.round)[0];
  const asked =
    version.state === "draft" && last?.state === "changes_requested"
      ? last.decisions.at(-1)
      : undefined;
  const published = resource.publishedVersion;
  const links = (
    <span className="flex flex-wrap gap-x-4 text-sm">
      {showing ? null : (
        <StepLink href={`${base}?version=${version.id}#content`}>
          Read version {version.number}
        </StepLink>
      )}
      {published ? (
        <StepLink
          href={`${base}?version=${version.id}&against=${published.id}#content`}
        >
          Compare with the published version
        </StepLink>
      ) : null}
    </span>
  );

  return (
    <section
      aria-label="What's next"
      className={`${cardClass} space-y-4 border-violet-300 p-6 dark:border-violet-500/40`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 font-medium text-zinc-900 dark:text-zinc-100">
            Version {version.number}
            <Pill tone={VERSION_STATE[version.state].tone}>
              {VERSION_STATE[version.state].label}
            </Pill>
          </h2>
          <p className="text-sm text-zinc-500">
            {version.state === "draft"
              ? may.edit
                ? "Submit it when it's ready; it can't change during the review."
                : "Being written. Its author, owners and maintainers may edit and submit it."
              : version.state === "in_review"
                ? may.approve
                  ? "Read it, then decide."
                  : `Waiting for ${approvers.join(" or ")} to approve it.`
                : published
                  ? `Publish it to replace version ${published.number}.`
                  : "Publish it, so agents can find it."}
          </p>
        </div>
        {links}
      </div>

      {asked ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
          {actorName(asked.decidedBy, names)} asked for changes: {asked.comment}
        </p>
      ) : null}
      {version.state === "in_review" && last?.comment ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          {actorName(last.requestedBy, names)}: {last.comment}
        </p>
      ) : null}

      {version.state === "draft" && may.edit ? (
        <div className="space-y-4">
          <SubmitForm
            action={submitVersionAction.bind(...bound, version.revision)}
          />
          <StepLink href={`${base}/edit`}>Edit the draft</StepLink>
        </div>
      ) : null}
      {version.state === "in_review" ? (
        <>
          <DecisionForm
            action={decideVersionAction.bind(...bound)}
            mayApprove={may.approve}
          />
          {may.edit ? (
            <ActionButton
              action={withdrawVersionAction.bind(...bound)}
              label="Take it back to edit"
              pendingLabel="Taking it back…"
            />
          ) : null}
        </>
      ) : null}
      {version.state === "approved" ? (
        <ActionButton
          action={publishVersionAction.bind(...bound)}
          label="Publish"
          pendingLabel="Publishing…"
          variant="primary"
        />
      ) : null}
    </section>
  );
}

function StepLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      className="text-sm text-violet-600 hover:underline dark:text-violet-400"
    >
      {children}
    </Link>
  );
}

function Versions({
  organizationId,
  resource,
  versions,
  names,
  base,
}: {
  organizationId: string;
  resource: KnowledgeResource;
  versions: KnowledgeVersionSummary[];
  names: ReadonlyMap<string, string>;
  base: string;
}) {
  const restorable = resource.status !== "archived" && !resource.openVersion;
  return (
    <DataTable
      minWidth={680}
      rows={versions}
      rowKey={(version) => version.id}
      empty="No versions."
      columns={[
        {
          key: "version",
          label: "Version",
          cell: (version) => (
            <StepLink href={`${base}?version=${version.id}#content`}>
              Version {version.number}
            </StepLink>
          ),
        },
        {
          key: "state",
          label: "Status",
          cell: (version) => (
            <Pill tone={VERSION_STATE[version.state].tone}>
              {VERSION_STATE[version.state].label}
            </Pill>
          ),
        },
        {
          key: "what",
          label: "What changed",
          cell: (version) => (
            <>
              {version.changeSummary ?? "—"}
              <span className="block text-xs text-zinc-500">
                {actorName(version.authoredBy, names)},{" "}
                {shortDate(version.createdAt)}
              </span>
            </>
          ),
        },
        {
          key: "actions",
          label: "Actions",
          hideLabel: true,
          right: true,
          cell: (version) => {
            const before = versions.find(
              (v) => v.number === version.number - 1,
            );
            return (
              <span className="flex items-center justify-end gap-4">
                {before ? (
                  <StepLink
                    href={`${base}?version=${version.id}&against=${before.id}#content`}
                  >
                    Compare with {before.number}
                  </StepLink>
                ) : null}
                {restorable && version.state === "superseded" ? (
                  <ActionButton
                    action={restoreVersionAction.bind(
                      null,
                      organizationId,
                      resource.id,
                      version.id,
                      version.number,
                    )}
                    label="Restore"
                    pendingLabel="Restoring…"
                  />
                ) : null}
              </span>
            );
          },
        },
      ]}
    />
  );
}

/** Whether agents can find a version that was published (Seshat's answer). */
function Indexing({ version }: { version: KnowledgeVersionSummary }) {
  if (!version.indexing || version.state !== "published") return null;
  const { status, error } = version.indexing;
  return (
    <div className={`${cardClass} px-6`}>
      <Facts
        facts={[
          [
            "Published",
            version.publishedAt ? shortDate(version.publishedAt) : "—",
          ],
          [
            "Agents can find it",
            status === "indexed" ? (
              <Pill key="i" tone="good">
                Yes
              </Pill>
            ) : status === "pending" ? (
              <Pill key="i" tone="waiting" hint="Seshat is indexing it">
                In a moment
              </Pill>
            ) : (
              <Pill key="i" tone="bad" hint={error ?? undefined}>
                No: indexing failed
              </Pill>
            ),
          ],
        ]}
      />
    </div>
  );
}

const REVIEW_STATE: Record<KnowledgeReview["state"], string> = {
  open: "waiting for a decision",
  approved: "approved",
  rejected: "rejected",
  changes_requested: "changes asked for",
  withdrawn: "taken back",
};

function Reviews({
  reviews,
  names,
}: {
  reviews: KnowledgeReview[];
  names: ReadonlyMap<string, string>;
}) {
  return (
    <Panel title="Reviews of this version">
      <ul className="divide-y divide-zinc-200 border-t border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
        {reviews.map((review) => (
          <li key={review.id} className="space-y-1 px-6 py-3.5">
            <p>
              Round {review.round}: {REVIEW_STATE[review.state]}
              <span className="text-zinc-500">
                {" "}
                · submitted by {actorName(review.requestedBy, names)},{" "}
                {shortDate(review.requestedAt)}
              </span>
            </p>
            {review.decisions.map((decision) => (
              <p key={decision.id} className="text-zinc-500">
                {actorName(decision.decidedBy, names)}
                {decision.comment ? `: ${decision.comment}` : " decided"}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const LINE = {
  added:
    "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200",
  removed: "bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200",
  same: "",
  gap: "text-zinc-400 dark:text-zinc-600",
};
const SIGN = { added: "+", removed: "−", same: " ", gap: " " };

function Diff({ text }: { text: string }) {
  const lines = diffLines(text);
  if (lines.length === 0) {
    return <p className="text-sm text-zinc-500">They say the same.</p>;
  }
  return (
    <div className="overflow-x-auto font-mono text-xs leading-relaxed">
      {lines.map((line, index) => (
        <p
          key={index}
          className={`px-2 break-words whitespace-pre-wrap ${LINE[line.kind]}`}
        >
          {SIGN[line.kind]} {line.kind === "gap" ? "⋯" : line.text}
        </p>
      ))}
    </div>
  );
}
