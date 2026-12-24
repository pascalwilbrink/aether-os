import { atlasRedirect } from "@/lib/moved-to-atlas";

/** The organization's tool servers are managed in Atlas (Capabilities). */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/orgs/[organizationId]/tool-servers">,
) {
  const { organizationId } = await params;
  return atlasRedirect(`/orgs/${organizationId}/capabilities`);
}
