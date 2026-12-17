import { Suspense } from "react";

import { TemplateList } from "@/app/components/work/template-views";
import { requireOrganization } from "@/lib/auth/current";
import { templatePath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/work/templates">;

/** The organization's templates of work. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const scope = { organizationId, projectId: null };
  const session = await requireOrganization(
    organizationId,
    templatePath(scope),
  );
  const query = await searchParams;
  return (
    <TemplateList
      token={session.accessToken}
      scope={scope}
      archived={query.show === "archived"}
      crumbs={[]}
    />
  );
}
