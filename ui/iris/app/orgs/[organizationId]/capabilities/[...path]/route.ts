import { atlasRedirect } from "@/lib/moved-to-atlas";

/**
 * Capabilities (tool servers, skills, skill evolution's settings) are
 * managed in Atlas; Kerykes's links to the Skill evolution page arrive here.
 */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/orgs/[organizationId]/capabilities/[...path]">,
) {
  const { organizationId, path } = await params;
  return atlasRedirect(
    `/orgs/${organizationId}/capabilities/${path.map(encodeURIComponent).join("/")}`,
  );
}
