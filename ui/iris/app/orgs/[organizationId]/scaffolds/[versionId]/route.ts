import { unstable_rethrow } from "next/navigation";

import { scaffoldParametersSchema } from "@/lib/api/archeion";
import { ApiError } from "@/lib/api/http";
import { currentSession } from "@/lib/auth/current";
import { scaffoldSourceOf } from "@/lib/scaffolds";

/**
 * A scaffold version's parameters' schema, for the starting point's fields
 * (`ScaffoldFields`): asked of Archeion with the person's own token, where
 * `?from=`, `?kind=` and `?item=` or `?share=` say it comes from.
 */
export async function GET(
  request: Request,
  {
    params,
  }: { params: Promise<{ organizationId: string; versionId: string }> },
) {
  const { organizationId, versionId } = await params;
  const session = await currentSession();
  if (!session || session.organizationId !== organizationId) {
    return Response.json(
      { detail: "Sign in again to read this scaffold." },
      { status: 401 },
    );
  }
  const source = scaffoldSourceOf(new URL(request.url).searchParams);
  if (!source) {
    return Response.json(
      { detail: "Say where the scaffold comes from." },
      { status: 400 },
    );
  }
  try {
    return Response.json(
      {
        parametersSchema: await scaffoldParametersSchema(
          session.accessToken,
          organizationId,
          source,
          versionId,
        ),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    // A refused token signs the person out, as on any page (lib/api/http.ts).
    unstable_rethrow(error);
    const status =
      error instanceof ApiError && error.status < 500 ? error.status : 503;
    return Response.json(
      { detail: error instanceof Error ? error.message : "Unavailable" },
      { status },
    );
  }
}
