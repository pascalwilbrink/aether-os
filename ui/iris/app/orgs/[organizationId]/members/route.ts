import { atlasRedirect } from "@/lib/moved-to-atlas";

/** The organization's people and service accounts are managed in Atlas. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/orgs/[organizationId]/members">,
) {
  const { organizationId } = await params;
  return atlasRedirect(`/orgs/${organizationId}/members`);
}
