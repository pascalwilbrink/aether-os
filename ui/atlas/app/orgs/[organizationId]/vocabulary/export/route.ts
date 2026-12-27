import { exportConcepts } from "@/lib/api/episteme";
import { requireAdmin } from "@/lib/auth/current";
import { orgPath } from "@/lib/pages";

/**
 * The SKOS export (`GET …/concepts/export`) as a download: Episteme's
 * answer with the person's token, never through the browser.
 */
export async function GET(
  request: Request,
  { params }: RouteContext<"/orgs/[organizationId]/vocabulary/export">,
) {
  const { organizationId } = await params;
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/vocabulary"),
  );
  const format =
    new URL(request.url).searchParams.get("format") === "turtle"
      ? "turtle"
      : "jsonld";
  const answer = await exportConcepts(accessToken, organizationId, format);
  if (!answer.ok) {
    return new Response(`Episteme answered ${answer.status}.`, { status: 502 });
  }
  return new Response(answer.body, {
    headers: {
      "content-type":
        answer.headers.get("content-type") ?? "application/octet-stream",
      "content-disposition": `attachment; filename="vocabulary.${format === "turtle" ? "ttl" : "jsonld"}"`,
      "cache-control": "no-store",
    },
  });
}
