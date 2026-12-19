import { Suspense } from "react";

import { FormPage } from "@aether-os/harmonia";
import { organizationRoles } from "@aether-os/sign-in";
import { requireOrganization } from "@/lib/auth/current";

import { createToolServerAction } from "../actions";
import { ToolServerForm } from "../tool-server-form";

type Props = PageProps<"/orgs/[organizationId]/tool-servers/new">;

/** Registering a tool server (MCP); owners and admins. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: Props) {
  const { organizationId } = await params;
  const path = `/orgs/${organizationId}/tool-servers`;
  const session = await requireOrganization(organizationId, `${path}/new`);
  const manages = organizationRoles(session.accessToken).some(
    (role) => role === "owner" || role === "admin",
  );
  return (
    <FormPage
      title="Add a tool server"
      back={{ href: path, label: "Tool servers" }}
      description="An MCP server your agents can take tools from."
    >
      {manages ? (
        <ToolServerForm
          action={createToolServerAction.bind(null, organizationId)}
        />
      ) : (
        <p>Owners and admins add tool servers.</p>
      )}
    </FormPage>
  );
}
