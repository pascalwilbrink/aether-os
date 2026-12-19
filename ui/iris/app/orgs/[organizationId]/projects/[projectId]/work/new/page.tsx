import { Suspense } from "react";

import { NewWork } from "@/app/components/work/new-work";
import { requireOrganization } from "@/lib/auth/current";
import { workPath } from "@/lib/work";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/work/new">;

/** New work (Ergon). */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, projectId } = await params;
  const scope = { organizationId, projectId };
  await requireOrganization(organizationId, `${workPath(scope)}/new`);
  return <NewWork scope={scope} />;
}
