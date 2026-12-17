import { Suspense } from "react";

import { TemplateView } from "@/app/components/work/template-views";
import { getProject } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { templatePath } from "@/lib/work";

type Props =
  PageProps<"/orgs/[organizationId]/projects/[projectId]/work/templates/[templateId]">;

/** A template of work, from a project's pages. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, projectId, templateId } = await params;
  const scope = { organizationId, projectId };
  const session = await requireOrganization(
    organizationId,
    templatePath(scope, templateId),
  );
  const project = await getProject(
    session.accessToken,
    organizationId,
    projectId,
  );
  return (
    <TemplateView
      token={session.accessToken}
      scope={scope}
      templateId={templateId}
      crumbs={[
        {
          href: `/orgs/${organizationId}/projects/${projectId}`,
          label: project.name,
        },
      ]}
    />
  );
}
