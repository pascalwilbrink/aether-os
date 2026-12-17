import { Suspense } from "react";

import { TemplateList } from "@/app/components/work/template-views";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { templatePath } from "@/lib/work";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/work/templates">;

/** The templates of work a project can use. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Props) {
  const { organizationId, projectId } = await params;
  const scope = { organizationId, projectId };
  const session = await requireOrganization(
    organizationId,
    templatePath(scope),
  );
  const project = await getProject(
    session.accessToken,
    organizationId,
    projectId,
  );
  const query = await searchParams;
  return (
    <TemplateList
      token={session.accessToken}
      scope={scope}
      archived={query.show === "archived"}
      crumbs={[
        {
          href: `/orgs/${organizationId}/projects/${projectId}`,
          label: project.name,
        },
      ]}
    />
  );
}
