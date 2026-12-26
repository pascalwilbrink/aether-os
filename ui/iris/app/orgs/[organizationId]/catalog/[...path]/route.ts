import { atlasRedirect } from "@/lib/moved-to-atlas";

/**
 * The catalog (templates, starter kits, provisioning plans and their
 * applications) is Atlas's; Kerykes's links to a plan arrive here.
 */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/orgs/[organizationId]/catalog/[...path]">,
) {
  const { organizationId, path } = await params;
  return atlasRedirect(
    `/orgs/${organizationId}/catalog/${path.map(encodeURIComponent).join("/")}`,
  );
}
