import { Suspense } from "react";

import { NewWorkTemplate } from "@/app/components/work/template-views";
import { requireOrganization } from "@/lib/auth/current";
import { templatePath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work/templates/new">;

/** A new template of work. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId } = await params;
  const scope = { organizationId, projectId: null };
  const { accessToken } = await requireOrganization(organizationId, `${templatePath(scope)}/new`);
  return <NewWorkTemplate token={accessToken} scope={scope} />;
}
