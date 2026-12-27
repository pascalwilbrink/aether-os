import { Suspense } from "react";
import Link from "next/link";

import {
  getIncomingShare,
  listShareVersions,
  type CatalogVersion,
  type StarterKitVersion,
} from "@/lib/api/archeion";
import { listDepartments, listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { kitModelChoices } from "@/lib/kit-models";
import { parameterFields, shareStatusLabel } from "@/lib/kits";
import { orgPath, orNotFound } from "@/lib/pages";
import { loadPublishedAgents } from "@/lib/published-agents";

import { ActionButton } from "../../../../../components/action-button";
import {
  Card,
  Loading,
  PageHeader,
  Section,
} from "../../../../../components/ui";
import { createSharedPlanAction, decideShareAction } from "../../actions";
import { KitForm } from "../../kits/[starterKitId]/kit-form";

type Props = PageProps<"/orgs/[organizationId]/catalog/shares/[shareId]">;

/**
 * A template or starter kit another organization offered this one
 * (Archeion's share): whose it is, its status with **Accept** or
 * **Decline**, and, while it's offered or accepted, its published and
 * deprecated versions (`?version=` chooses one). An accepted kit has **New
 * project from this kit**, as the organization's own kits do; an accepted
 * template is used by references to its name and by tasks' scaffolds.
 */
export default function SharePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { organizationId, shareId } = await params;
  const { version: chosen } = await searchParams;
  const base = orgPath(organizationId, `/catalog/shares/${shareId}`);
  const { accessToken: token } = await requireAdmin(organizationId, base);
  const share = await orNotFound(
    getIncomingShare(token, organizationId, shareId),
  );
  const readable = share.status !== "declined";
  const versions: CatalogVersion[] = readable
    ? await listShareVersions(token, organizationId, shareId)
    : [];
  const version =
    versions.find((v) => v.id === chosen) ??
    versions.find((v) => v.id === share.item.latestVersion?.id) ??
    null;
  const kit = share.kind === "starter-kit";
  const usable = share.status === "accepted" && kit && version !== null;
  const [projects, departments, agents, models] = usable
    ? await Promise.all([
        listProjects(token, organizationId),
        listDepartments(token, organizationId),
        loadPublishedAgents(token, organizationId),
        kitModelChoices(token),
      ])
    : [[], [], [], []];
  const setup = usable
    ? ((version as StarterKitVersion).manifest.spec.setup ?? null)
    : null;
  const decide = (decision: "accept" | "decline") =>
    decideShareAction.bind(null, organizationId, shareId, decision);

  return (
    <div className="space-y-8">
      <PageHeader
        title={share.item.displayName}
        description={
          [
            `${kit ? "A starter kit" : "A template"} of ${share.ownerOrganizationName}'s, shared with this organization.`,
            share.item.description || null,
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        back={{
          href: orgPath(organizationId, "/catalog"),
          label: "Templates & kits",
        }}
      >
        {share.status !== "accepted" ? (
          <ActionButton
            label="Accept"
            pendingLabel="Accepting…"
            action={decide("accept")}
          />
        ) : null}
        {share.status !== "declined" ? (
          <ActionButton
            label={share.status === "accepted" ? "Stop using it" : "Decline"}
            pendingLabel="Declining…"
            confirm={
              share.status === "accepted"
                ? `Stop using ${share.name}? Its versions no longer compose here; what was made from it stays.`
                : undefined
            }
            action={decide("decline")}
          />
        ) : null}
      </PageHeader>
      <Card>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-zinc-500">Name</dt>
          <dd className="font-mono">{share.name}</dd>
          <dt className="text-zinc-500">From</dt>
          <dd>
            {share.ownerOrganizationName}
            <span className="ml-2 font-mono text-xs text-zinc-500">
              {share.ownerOrganizationId}
            </span>
          </dd>
          <dt className="text-zinc-500">Status</dt>
          <dd>
            {share.status === "offered"
              ? "Offered: accept it to use it"
              : shareStatusLabel(share.status)}
            {share.item.status === "archived"
              ? " · archived by its owner (its name no longer resolves)"
              : ""}
          </dd>
          <dt className="text-zinc-500">Offered</dt>
          <dd>{share.offeredAt.slice(0, 10)}</dd>
        </dl>
      </Card>
      {readable ? (
        <Section title="Versions">
          <ShareVersions
            versions={versions}
            chosenId={version?.id ?? null}
            base={base}
          />
        </Section>
      ) : (
        <p className="text-sm text-zinc-500">
          Declined: accept it to see its versions again.
        </p>
      )}
      {usable && version ? (
        <Section title="New project from this kit">
          <Card>
            <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
              v{version.version}
              {version.status === "published" ? "" : ` (${version.status})`}.
              Its dependencies come from {share.ownerOrganizationName}&apos;s
              catalog. Nothing is made until you&apos;ve seen the plan and
              applied it.
              {setup ? ` Its setup task: ${setup.title}.` : ""}
            </p>
            <KitForm
              action={createSharedPlanAction.bind(
                null,
                organizationId,
                shareId,
                version.id,
                crypto.randomUUID(),
              )}
              fields={parameterFields(version.parametersSchema)}
              models={models}
              projects={projects
                .filter((project) => project.status === "active")
                .map((project) => ({ id: project.id, name: project.name }))}
              departments={departments
                .filter((department) => department.status === "active")
                .map((department) => ({
                  id: department.id,
                  name: department.name,
                }))}
              agents={
                setup?.agent
                  ? null
                  : agents.map((agent) => ({ id: agent.id, name: agent.name }))
              }
            />
          </Card>
        </Section>
      ) : null}
    </div>
  );
}

/** The shared versions, newest first, each linking to itself (`?version=`). */
function ShareVersions({
  versions,
  chosenId,
  base,
}: {
  versions: CatalogVersion[];
  chosenId: string | null;
  base: string;
}) {
  if (versions.length === 0) {
    return <p className="text-sm text-zinc-500">Nothing published yet.</p>;
  }
  return (
    <Card>
      <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
        {versions.map((v) => (
          <li
            key={v.id}
            className="flex flex-wrap items-center justify-between gap-4 py-2.5"
          >
            <span>
              <span className="font-medium">v{v.version}</span>
              <span className="ml-2 text-zinc-500">
                {v.status}
                {v.publishedAt
                  ? ` · published ${v.publishedAt.slice(0, 10)}`
                  : ""}
              </span>
              <span className="ml-2 font-mono text-xs text-zinc-500">
                {v.id}
              </span>
            </span>
            {v.id === chosenId ? (
              <span className="text-zinc-500">Chosen</span>
            ) : (
              <Link
                href={`${base}?version=${v.id}`}
                className="text-violet-600 hover:text-violet-500 dark:text-violet-400"
              >
                Choose it
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
