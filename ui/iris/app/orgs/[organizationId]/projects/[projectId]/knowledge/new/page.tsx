import { Suspense } from "react";

import { FormPage } from "@aether-os/harmonia";
import { requireOrganization } from "@/lib/auth/current";

import { NewKnowledgeItemForm } from "../knowledge-forms";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/knowledge/new">;

/** Writing a knowledge item. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, projectId } = await params;
  const path = `/orgs/${organizationId}/projects/${projectId}/knowledge`;
  await requireOrganization(organizationId, `${path}/new`);
  return (
    <FormPage
      title="Write something down"
      back={{ href: path, label: "Knowledge" }}
      description="A decision, convention, fact or lesson agents should know about this project."
    >
      <NewKnowledgeItemForm project={{ organizationId, projectId }} />
    </FormPage>
  );
}
