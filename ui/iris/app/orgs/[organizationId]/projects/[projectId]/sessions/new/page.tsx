import { Suspense } from "react";

import { FormPage } from "@aether-os/harmonia";
import { listAgents, listCouncils } from "@/lib/api/agora";
import { requireOrganization } from "@/lib/auth/current";

import { NewSessionForm } from "../new-session-form";

type Props = PageProps<"/orgs/[organizationId]/projects/[projectId]/sessions/new">;

/** Starting a session with an agent or a council. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId, projectId } = await params;
  const path = `/orgs/${organizationId}/projects/${projectId}/sessions`;
  const { accessToken } = await requireOrganization(
    organizationId,
    `${path}/new`,
  );
  const [agents, councils] = await Promise.all([
    listAgents(accessToken, organizationId),
    listCouncils(accessToken, organizationId).catch(() => ({ items: [] })),
  ]);
  return (
    <FormPage
      title="New session"
      back={{ href: path, label: "Sessions" }}
      description="Talk to an agent, or to a council of agents, about this project."
    >
      <NewSessionForm
        project={{ organizationId, projectId }}
        agents={ready(agents.items)}
        councils={ready(councils.items)}
      />
    </FormPage>
  );
}

/** Those that can answer: active, with a published version. */
const ready = (
  items: {
    id: string;
    name: string;
    status: string;
    latestVersionId: string | null;
  }[],
) =>
  items
    .filter((item) => item.status === "active" && item.latestVersionId)
    .map(({ id, name }) => ({ id, name }));
