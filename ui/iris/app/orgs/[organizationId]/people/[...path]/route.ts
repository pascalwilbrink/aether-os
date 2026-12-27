import { atlasRedirect } from "@/lib/moved-to-atlas";

/**
 * People are Atlas's; Kerykes's notice that a person deleted their account
 * links to the person here.
 */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/orgs/[organizationId]/people/[...path]">,
) {
  const { organizationId, path } = await params;
  return atlasRedirect(
    `/orgs/${organizationId}/people/${path.map(encodeURIComponent).join("/")}`,
  );
}
