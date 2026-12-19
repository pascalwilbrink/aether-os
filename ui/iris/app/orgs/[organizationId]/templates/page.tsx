import Link from "next/link";
import { Suspense } from "react";

import { buttonClass, CardGrid, PageHeader } from "@aether-os/harmonia";
import { listOrganizationTaskTemplates } from "@/lib/api/hephaestus";
import { requireOrganization } from "@/lib/auth/current";

type Props = PageProps<"/orgs/[organizationId]/templates">;

/** The organization-wide task templates (Hephaestus); projects add their own on their pages. */
export default function TemplatesPage({ params }: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Templates params={params} />
    </Suspense>
  );
}

async function Templates({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/templates`,
  );
  const templates = await listOrganizationTaskTemplates(
    session.accessToken,
    organizationId,
  );
  const active = templates.items.filter(
    (template) => template.status === "active",
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Templates"
        count={active.length}
        description="Task templates every project of the organization can start tasks from, with their definition of done. A project's own templates are on its page."
      >
        <Link
          href={`/orgs/${organizationId}/templates/new`}
          className={buttonClass}
        >
          New template
        </Link>
      </PageHeader>
      <CardGrid
        empty="No organization-wide templates yet."
        items={active.map((template) => ({
          key: template.id,
          href: `/orgs/${organizationId}/templates/${template.id}`,
          title: template.name,
          description: template.description,
          meta: `Version ${template.latestVersion}`,
        }))}
      />
    </div>
  );
}
