import { Suspense } from "react";

import { TemplateView } from "@/app/components/work/template-views";
import { requireOrganization } from "@/lib/auth/current";
import { templatePath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work/templates/[templateId]">;

/** A template of work, from the organization's pages. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, templateId } = await params;
  const scope = { organizationId, projectId: null };
  const session = await requireOrganization(
    organizationId,
    templatePath(scope, templateId),
  );
  return (
    <TemplateView
      token={session.accessToken}
      scope={scope}
      templateId={templateId}
      crumbs={[]}
    />
  );
}
