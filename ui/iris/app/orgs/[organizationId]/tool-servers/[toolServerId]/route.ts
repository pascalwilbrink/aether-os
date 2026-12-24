import { atlasRedirect } from "@/lib/moved-to-atlas";

/** A tool server's page is in Atlas. */
export async function GET(
  _request: Request,
  {
    params,
  }: RouteContext<"/orgs/[organizationId]/tool-servers/[toolServerId]">,
) {
  const { organizationId, toolServerId } = await params;
  return atlasRedirect(
    `/orgs/${organizationId}/capabilities/tool-servers/${toolServerId}`,
  );
}
