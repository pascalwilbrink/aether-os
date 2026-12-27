import { Suspense } from "react";

import { getUsableStarterKit, listItemShares } from "@/lib/api/archeion";
import { listDepartments, listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { kitModelChoices } from "@/lib/kit-models";
import { parameterFields } from "@/lib/kits";
import { orgPath, orNotFound } from "@/lib/pages";
import { loadPublishedAgents } from "@/lib/published-agents";

import {
  ArchivedBadge,
  Card,
  Loading,
  PageHeader,
  Section,
} from "../../../../../components/ui";
import { createPlanAction } from "../../actions";
import { ArchiveButton, Sharing } from "../../sharing";
import { Versions } from "../../versions";
import { KitForm } from "./kit-form";

type Props = PageProps<"/orgs/[organizationId]/catalog/kits/[starterKitId]">;

/**
 * A starter kit, the organization's or the shared catalog's (marked
 * "Shared"): what it is, its versions (the organization's own with
 * **Publish**, **Deprecate** and **Download**), and **New project from this
 * kit**: the version (`?version=`, its latest published by default), its
 * parameters (from the version's schema), the project (new, or an existing
 * one) and, when the kit names no agent for its setup task, the agent that
 * runs it. Sent, it becomes a provisioning plan (nothing made yet), shown
 * on its own page before it's applied. The organization's own kit also
 * has **Archive** and who it's shared with (`Sharing`).
 */
export default function KitPage({ params, searchParams }: Props) {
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
  const { organizationId, starterKitId } = await params;
  const { version: chosen } = await searchParams;
  const base = orgPath(organizationId, `/catalog/kits/${starterKitId}`);
  const session = await requireAdmin(organizationId, base);
  const token = session.accessToken;
  const { kit, versions } = await orNotFound(
    getUsableStarterKit(token, organizationId, starterKitId),
  );
  const own = kit.organizationId !== null;
  const [projects, departments, agents, models, shares] = await Promise.all([
    listProjects(token, organizationId),
    listDepartments(token, organizationId),
    loadPublishedAgents(token, organizationId),
    kitModelChoices(token),
    own
      ? listItemShares(token, organizationId, "starter-kits", kit.id)
      : Promise.resolve([]),
  ]);
  // A published version by default; a draft or deprecated one only when chosen.
  const version =
    versions.find((v) => v.id === chosen) ??
    versions.find((v) => v.id === kit.latestVersion?.id) ??
    null;
  const setup = version?.manifest.spec.setup ?? null;

  return (
    <div className="space-y-8">
      <PageHeader
        title={kit.displayName}
        description={
          [
            kit.organizationId === null
              ? "Shared: one of the platform's own kits, every organization's to use."
              : null,
            kit.description || null,
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        back={{
          href: orgPath(organizationId, "/catalog"),
          label: "Templates & kits",
        }}
      >
        <ArchivedBadge status={kit.status} />
        {own && kit.status === "active" ? (
          <ArchiveButton
            organizationId={organizationId}
            kind="starter-kits"
            itemId={kit.id}
            name={kit.name}
          />
        ) : null}
      </PageHeader>
      <Section title="Versions">
        <Versions
          organizationId={organizationId}
          kind="starter-kits"
          itemId={kit.id}
          versions={versions}
          chosenId={version?.id ?? null}
          own={own && kit.status === "active"}
          base={base}
          chosenLabel="Chosen below"
        />
      </Section>
      <Section title="New project from this kit">
        {!version ? (
          <p className="text-sm text-zinc-500">
            The kit has no published version yet: publish one, or choose a draft
            above.
          </p>
        ) : (
          <Card>
            <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
              v{version.version}
              {version.status === "published" ? "" : ` (${version.status})`}.
              Nothing is made until you&apos;ve seen the plan and applied it.
              {setup ? ` Its setup task: ${setup.title}.` : ""}
            </p>
            <KitForm
              action={createPlanAction.bind(
                null,
                organizationId,
                starterKitId,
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
              // The kit's own setup agent, when it names one, is made by the plan.
              agents={
                setup?.agent
                  ? null
                  : agents.map((agent) => ({ id: agent.id, name: agent.name }))
              }
            />
          </Card>
        )}
      </Section>
      {own ? (
        <Section title="Shared with other organizations">
          <Sharing
            organizationId={organizationId}
            kind="starter-kits"
            itemId={kit.id}
            active={kit.status === "active"}
            shares={shares}
          />
        </Section>
      ) : null}
    </div>
  );
}
