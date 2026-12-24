import { atlasRedirect } from "@/lib/moved-to-atlas";

/** The organization's budget is managed in Atlas (Models & providers). */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/orgs/[organizationId]/budget">,
) {
  const { organizationId } = await params;
  return atlasRedirect(`/orgs/${organizationId}/models`);
}
