import { Suspense } from "react";

import { FormPage } from "@aether-os/harmonia";
import { requireOrganization } from "@/lib/auth/current";

import { createSkillAction } from "../actions";
import { SkillForm } from "../skill-form";

type Props = PageProps<"/orgs/[organizationId]/skills/new">;

/** Writing or uploading a skill. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId } = await params;
  const path = `/orgs/${organizationId}/skills`;
  await requireOrganization(organizationId, `${path}/new`);
  return (
    <FormPage
      title="New skill"
      back={{ href: path, label: "Skills" }}
      description="Write its SKILL.md here, or upload the skill's folder (or a .zip of it) with its references and scripts: its SKILL.md opens in the editor, to check before it's saved."
    >
      <SkillForm action={createSkillAction.bind(null, organizationId)} />
    </FormPage>
  );
}
