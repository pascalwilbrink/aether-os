import Link from "next/link";
import { Suspense } from "react";

import {
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

import { listAuditEntries } from "@/lib/api/mnemon";
import { listOrganizationUsers, listServiceAccounts } from "@/lib/api/pistis";
import { listProjects } from "@/lib/api/polis";
import {
  AUDIT_SERVICES,
  auditFiltersFrom,
  auditHref,
  auditQuery,
  auditRows,
  type AuditFilters,
  type Names,
} from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath, orNull } from "@/lib/pages";

import { DetailSkeleton, Empty, Panel } from "../../../components/detail";
import {
  Cell,
  PageTop,
  Table,
  Unavailable,
} from "../../../components/oversight";

type Props = PageProps<"/orgs/[organizationId]/audit">;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "UTC",
  });

/**
 * The organization's audit log (Mnemon, `docs/audit.md`): every change its
 * services recorded, newest first, filtered in the URL, a page at a time.
 */
export default function AuditPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the audit log" />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId } = await params;
  const { filters, cursor } = auditFiltersFrom(await searchParams);
  const path = orgPath(organizationId, "/audit");
  const { accessToken: token } = await requireAdmin(
    organizationId,
    auditHref(path, filters, cursor),
  );
  // Mnemon is this page's source: if it doesn't answer, the error page says so.
  const [page, users, accounts, projects] = await Promise.all([
    listAuditEntries(token, organizationId, auditQuery(filters), cursor),
    orNull(listOrganizationUsers(token, organizationId)),
    orNull(listServiceAccounts(token, organizationId)),
    orNull(listProjects(token, organizationId)),
  ]);
  const names: Names = new Map();
  for (const user of users ?? [])
    names.set(user.id, { name: user.displayName, kind: "person" });
  for (const account of accounts ?? []) {
    names.set(account.id, { name: account.name, kind: "service account" });
  }
  const projectNames = new Map(
    (projects ?? []).map((project) => [project.id, project.name]),
  );
  const rows = auditRows(page.items, names, projectNames);
  const filtered = Object.keys(filters).length > 0;
  const by = (next: AuditFilters) => auditHref(path, { ...filters, ...next });

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="Administration"
        title="Audit log"
        description="Every change recorded by the organization's services: who made it and on whose behalf, what changed, where and when. Kept 400 days. Sign-ins, API keys and files aren't recorded yet."
      />

      <form
        method="get"
        action={path}
        className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-6 sm:grid-cols-2 lg:grid-cols-4 dark:border-zinc-800 dark:bg-[#141418]"
      >
        <Field label="Service">
          <select
            name="service"
            defaultValue={filters.service ?? ""}
            className={inputClass}
          >
            <option value="">Every service</option>
            {AUDIT_SERVICES.map((entry) => (
              <option key={entry.service} value={entry.service}>
                {entry.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Who">
          <select
            name="actor"
            defaultValue={filters.actor ?? ""}
            className={inputClass}
          >
            <option value="">Anyone</option>
            {filters.actor && !names.has(filters.actor) ? (
              <option value={filters.actor}>{filters.actor}</option>
            ) : null}
            {[...names].map(([sub, named]) => (
              <option key={sub} value={sub}>
                {named.name} ({named.kind})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Project">
          <select
            name="projectId"
            defaultValue={filters.projectId ?? ""}
            className={inputClass}
          >
            <option value="">Every project</option>
            {(projects ?? []).map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Event" hint="A type, or its start: task.">
          <input
            name="eventType"
            defaultValue={filters.eventType ?? ""}
            placeholder="membership.role-changed"
            maxLength={200}
            className={inputClass}
          />
        </Field>
        <Field label="From (UTC)">
          <input
            type="date"
            name="from"
            defaultValue={filters.from ?? ""}
            className={inputClass}
          />
        </Field>
        <Field label="To (UTC)">
          <input
            type="date"
            name="to"
            defaultValue={filters.to ?? ""}
            className={inputClass}
          />
        </Field>
        {filters.aggregateId ? (
          <input type="hidden" name="aggregateId" value={filters.aggregateId} />
        ) : null}
        <div className="flex items-end gap-3 lg:col-span-2">
          <button type="submit" className={buttonClass}>
            Filter
          </button>
          {filtered ? (
            <Link href={path} className={secondaryButtonClass}>
              Clear
            </Link>
          ) : null}
        </div>
        {filters.aggregateId ? (
          <p className="text-sm text-zinc-500 sm:col-span-2 lg:col-span-4">
            The history of one resource ({filters.aggregateId}).{" "}
            <Link
              href={by({ aggregateId: undefined })}
              className="underline underline-offset-2"
            >
              Show everything
            </Link>
          </p>
        ) : null}
      </form>

      {users && accounts ? null : (
        <Unavailable>
          Pistis didn&apos;t answer: people and service accounts are shown by
          their ID.
        </Unavailable>
      )}

      <Panel
        title={cursor ? "Older entries" : "Latest entries"}
        description="Newest first. Times in UTC."
      >
        {rows.length === 0 ? (
          <Empty>
            {filtered
              ? "Nothing matches these filters."
              : "Nothing recorded yet."}
          </Empty>
        ) : (
          <Table headings={["When", "Who", "What", "Where", "Details"]}>
            {rows.map((row) => (
              <tr key={row.id}>
                <Cell muted>
                  <time dateTime={row.occurredAt} className="whitespace-nowrap">
                    {when(row.occurredAt)}
                  </time>
                </Cell>
                <Cell>
                  {row.actorSub ? (
                    <Link
                      href={by({ actor: row.actorSub })}
                      className="font-medium hover:underline"
                    >
                      {row.who}
                    </Link>
                  ) : (
                    <span className="font-medium">{row.who}</span>
                  )}
                  <p className="text-xs text-zinc-500">
                    {row.kind}
                    {row.onBehalfOf ? `, for ${row.onBehalfOf}` : ""}
                  </p>
                </Cell>
                <Cell>
                  <Link
                    href={by({ eventType: row.eventType })}
                    className="hover:underline"
                  >
                    {row.what}
                  </Link>
                  <p className="font-mono text-xs text-zinc-500">
                    {row.eventType}
                  </p>
                </Cell>
                <Cell muted>
                  {row.service}
                  {row.project ? (
                    <p className="text-xs">
                      <Link
                        href={by({ projectId: row.projectId ?? undefined })}
                        className="hover:underline"
                      >
                        {row.project}
                      </Link>
                    </p>
                  ) : null}
                </Cell>
                <Cell muted>
                  <details>
                    <summary className="cursor-pointer select-none">
                      Payload
                    </summary>
                    <pre className="mt-2 max-w-md overflow-x-auto rounded-lg bg-zinc-50 p-3 text-xs dark:bg-zinc-900">
                      {row.payload}
                    </pre>
                    {row.payloadTruncated ? (
                      <p className="mt-1 text-xs">
                        Large payload: only its short fields were kept.
                      </p>
                    ) : null}
                    <Link
                      href={by({ aggregateId: row.aggregateId })}
                      className="mt-1 inline-block text-xs underline underline-offset-2"
                    >
                      This resource&apos;s history
                    </Link>
                  </details>
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <nav aria-label="Pages" className="flex justify-between gap-4">
        {cursor ? (
          <Link
            href={auditHref(path, filters)}
            className={secondaryButtonClass}
          >
            Newest
          </Link>
        ) : (
          <span />
        )}
        {page.nextCursor ? (
          <Link
            href={auditHref(path, filters, page.nextCursor)}
            className={secondaryButtonClass}
          >
            Older
          </Link>
        ) : null}
      </nav>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-zinc-700 dark:text-zinc-300">
        {label}
      </span>
      <div className="mt-1.5">{children}</div>
      {hint ? (
        <span className="mt-1 block text-xs text-zinc-500">{hint}</span>
      ) : null}
    </label>
  );
}
