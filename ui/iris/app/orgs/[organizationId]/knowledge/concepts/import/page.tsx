import Link from "next/link";
import { Suspense } from "react";

import { requireOrganization } from "@/lib/auth/current";

import { loadDirectory } from "../../directory";
import { ImportConceptsForm } from "./import-form";

type Props = PageProps<"/orgs/[organizationId]/knowledge/concepts/import">;

/**
 * Importing a glossary (`POST …/concepts/imports`): a CSV or SKOS file
 * becomes concept drafts with the same owner, scopes and stewards, each
 * then reviewed and published like any concept.
 */
export default function ImportConceptsPage({ params }: Props) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <ImportConcepts params={params} />
    </Suspense>
  );
}

async function ImportConcepts({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const base = `/orgs/${organizationId}/knowledge`;
  const session = await requireOrganization(
    organizationId,
    `${base}/concepts/import`,
  );
  const directory = await loadDirectory(session.accessToken, organizationId);
  const me = directory.personOfUser(session.sub);
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={base} className="underline">
            Knowledge
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Import a glossary</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Each term becomes a concept draft (at most 200 at once), owned and
          stewarded as chosen here. Terms already published by the same owner,
          and repeated ones, are skipped. Submit each draft for review when
          it&apos;s right.
        </p>
      </div>
      <ImportConceptsForm
        organizationId={organizationId}
        persons={directory.persons}
        departments={directory.departments}
        teams={directory.teams}
        projects={directory.projects}
        initialStewards={me ? [{ personId: me, role: "owner" }] : []}
      />
    </div>
  );
}
