import Link from "next/link";
import { Suspense } from "react";

import {
  listConcepts,
  listKnowledgeCategories,
  listKnowledgeTypeSchemas,
} from "@/lib/api/episteme";
import { requireOrganization } from "@/lib/auth/current";
import {
  STARTER_CONTENT,
  categoryChoices,
  parseOwner,
  ownerValue,
} from "@/lib/episteme";

import { loadDirectory } from "../directory";
import { NewResourceForm } from "../knowledge-forms";

type Props = PageProps<"/orgs/[organizationId]/knowledge/new">;

/** A new resource and its first draft (`?owner=` preselects who owns it; `?kind=concept` makes a concept). */
export default function NewKnowledgePage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <NewKnowledge {...props} />
    </Suspense>
  );
}

async function NewKnowledge({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const { owner, kind, term } = await searchParams;
  const concept = kind === "concept";
  const base = `/orgs/${organizationId}/knowledge`;
  const session = await requireOrganization(organizationId, `${base}/new`);
  // The taxonomy (Atlas's): none when Episteme can't list it.
  const [directory, categories, schemas] = await Promise.all([
    loadDirectory(session.accessToken, organizationId),
    listKnowledgeCategories(session.accessToken, organizationId).then(
      categoryChoices,
      () => [],
    ),
    listKnowledgeTypeSchemas(session.accessToken, organizationId).catch(
      () => [],
    ),
  ]);
  const me = directory.personOfUser(session.sub);
  const chosen = parseOwner(typeof owner === "string" ? owner : undefined);
  // The published concepts it may name; none when Episteme can't list them.
  const concepts = concept
    ? await listConcepts(session.accessToken, organizationId).then(
        (page) =>
          page.items.map((item) => ({
            id: item.resourceId,
            label: item.prefLabel,
            definition: item.definition,
          })),
        () => [],
      )
    : undefined;

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={base} className="underline">
            Knowledge
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">
          {concept ? "New concept" : "New knowledge"}
        </h1>
        {concept ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            A term the organization uses in its own way: agents look it up with{" "}
            <code>define_term</code> while they work.
          </p>
        ) : null}
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          It starts as a draft. Submit it for review when it&apos;s ready; once
          an approver approves it, it can be published.
          {me
            ? ""
            : " You aren't linked to a person of the organization, so you aren't offered as its owner."}
        </p>
      </div>
      <NewResourceForm
        organizationId={organizationId}
        persons={directory.persons}
        departments={directory.departments}
        teams={directory.teams}
        projects={directory.projects}
        start={{
          owner: chosen ? ownerValue(chosen) : "organization",
          content: concept ? "" : STARTER_CONTENT,
          // A term agents looked up without a match (Atlas's Vocabulary page).
          ...(concept && typeof term === "string" && term.trim()
            ? {
                prefLabel: term.trim().slice(0, 200),
                title: term.trim().slice(0, 200),
              }
            : {}),
        }}
        concepts={concepts}
        categories={categories}
        schemas={schemas}
        initialStewards={me ? [{ personId: me, role: "owner" }] : []}
      />
    </div>
  );
}
