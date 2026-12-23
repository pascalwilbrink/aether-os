import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import {
  getKnowledgeResource,
  listKnowledgeAudit,
  listKnowledgeVersions,
} from "@/lib/api/episteme";
import { requireOrganization } from "@/lib/auth/current";
import { auditSentence, scopeFieldsOf } from "@/lib/episteme";
import { formatTime } from "@/lib/tasks";

import { deleteResourceAction } from "../../actions";
import { loadDirectory } from "../../directory";
import {
  ArchiveForm,
  MetadataForm,
  ScopesForm,
  StewardsForm,
} from "../../knowledge-forms";

type Props =
  PageProps<"/orgs/[organizationId]/knowledge/[resourceId]/settings">;

/** Governance: title and tags, where it applies, stewards, archiving, and its record. */
export default function SettingsPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Settings {...props} />
    </Suspense>
  );
}

async function Settings({ params }: Props) {
  const { organizationId, resourceId } = await params;
  const path = `/orgs/${organizationId}/knowledge/${resourceId}`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${path}/settings`,
  );
  const [resource, audit, versions, directory] = await Promise.all([
    getKnowledgeResource(token, organizationId, resourceId),
    listKnowledgeAudit(token, organizationId, resourceId),
    listKnowledgeVersions(token, organizationId, resourceId),
    loadDirectory(token, organizationId),
  ]);
  const ref = { organizationId, resourceId, version: resource.version };
  const archived = resource.status === "archived";
  const numbers = new Map(versions.items.map((v) => [v.id, v.number]));
  // The forms start again from what's stored after every save (a new `version`).
  const key = String(resource.version);

  return (
    <div className="max-w-4xl space-y-10">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={path} className="underline">
            {resource.title}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Stewards and settings</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Its owners, or the organization&apos;s owners and admins, change
          these; Episteme refuses anyone else.
          {archived ? " It's archived: nothing here changes any more." : ""}
        </p>
      </div>

      {archived ? null : (
        <>
          <section className="space-y-3">
            <h2 className="font-medium">Title, description and tags</h2>
            <MetadataForm
              key={key}
              resource={ref}
              start={{
                title: resource.title,
                description: resource.description ?? "",
                tags: resource.tags.join(", "),
              }}
            />
          </section>

          <section className="space-y-3">
            <h2 className="font-medium">Where it applies</h2>
            <ScopesForm
              key={key}
              resource={ref}
              departments={directory.departments}
              teams={directory.teams}
              projects={directory.projects}
              checked={scopeFieldsOf(resource.scopes)}
            />
          </section>

          <section className="space-y-3">
            <h2 className="font-medium">Stewards</h2>
            <StewardsForm
              key={key}
              resource={ref}
              persons={directory.persons}
              stewards={resource.stewards}
            />
          </section>

          <section className="space-y-3">
            <h2 className="font-medium">
              {resource.publishedVersion ? "Archive" : "Archive or delete"}
            </h2>
            <ArchiveForm resource={ref} />
            {resource.publishedVersion ? null : (
              <div className="space-y-1">
                <p className="text-sm text-zinc-600 dark:text-zinc-400">
                  It was never published, so it can be deleted instead, versions
                  and all.
                </p>
                <ActionButton
                  action={deleteResourceAction.bind(null, ref)}
                  label="Delete"
                  pendingLabel="Deleting…"
                  confirmText="Delete it, with every version? This can't be undone."
                />
              </div>
            )}
          </section>
        </>
      )}

      <section id="record" className="space-y-2">
        <h2 className="font-medium">Record</h2>
        <ul className="space-y-2 text-sm">
          {audit.items.map((entry) => (
            <li key={entry.id}>
              <span className="text-zinc-500">
                {formatTime(entry.occurredAt)}
              </span>{" "}
              {auditSentence(entry, directory.userName, (id) =>
                numbers.get(id),
              )}
              {entry.reason ? (
                <span className="block whitespace-pre-wrap pl-3 text-zinc-600 dark:text-zinc-400">
                  {entry.reason}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
