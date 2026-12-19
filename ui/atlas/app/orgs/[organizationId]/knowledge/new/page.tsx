import Link from "next/link";
import { Suspense } from "react";

import { DetailSkeleton, FormPage } from "@aether-os/harmonia";

import { listDepartments, listPersons, listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { personsOfUser } from "@/lib/knowledge";
import { orgPath } from "@/lib/pages";

import { createResourceAction } from "../actions";
import { ResourceForm } from "../resource-form";

type Props = PageProps<"/orgs/[organizationId]/knowledge/new">;

/** A new policy, procedure, runbook, …: what it is, who answers for it, and its first draft. */
export default function NewResource({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the form" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const base = orgPath(organizationId, "/knowledge");
  const { accessToken: token, sub } = await requireAdmin(
    organizationId,
    `${base}/new`,
  );
  const [persons, departments, projects] = await Promise.all([
    listPersons(token, organizationId),
    listDepartments(token, organizationId),
    listProjects(token, organizationId),
  ]);
  const active = <T extends { id: string; name: string; status: string }>(
    items: T[],
  ) =>
    items
      .filter((item) => item.status === "active")
      .map(({ id, name }) => ({ id, name }));

  return (
    <FormPage
      title="New knowledge resource"
      description="It starts as a draft. Once it's reviewed and published, agents can find it."
      back={{ href: base, label: "Knowledge resources" }}
    >
      {persons.length === 0 ? (
        <p className="text-sm text-zinc-500">
          Someone has to answer for it, and the organization has no people yet.{" "}
          <Link
            href={orgPath(organizationId, "/people")}
            className="text-violet-600 underline dark:text-violet-400"
          >
            Add someone first
          </Link>
          .
        </p>
      ) : (
        <ResourceForm
          action={createResourceAction.bind(null, organizationId)}
          persons={persons.map((p) => ({
            id: p.id,
            name: p.name,
            signedUp: p.userId !== null,
          }))}
          me={[...personsOfUser(persons, sub)][0] ?? null}
          departments={active(departments)}
          projects={active(projects)}
        />
      )}
    </FormPage>
  );
}
