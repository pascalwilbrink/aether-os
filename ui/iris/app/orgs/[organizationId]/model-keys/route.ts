import { atlasRedirect } from "@/lib/moved-to-atlas";

/** The organization's model keys are managed in Atlas (Models & providers). */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/orgs/[organizationId]/model-keys">,
) {
  const { organizationId } = await params;
  return atlasRedirect(`/orgs/${organizationId}/models#providers`);
}
