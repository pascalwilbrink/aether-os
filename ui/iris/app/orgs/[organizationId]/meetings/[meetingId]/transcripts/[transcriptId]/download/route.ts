import { redirect } from "next/navigation";

import { meetingTranscriptDownloadUrl } from "@/lib/api/synaxis";
import { currentSession } from "@/lib/auth/current";
import { transcriptDownloadHref } from "@/lib/meeting-media";

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

/**
 * Downloads a meeting's transcript as Markdown or JSON: Synaxis's file,
 * asked with the person's own token and passed on as an attachment.
 */
export async function GET(
  request: Request,
  {
    params,
  }: {
    params: Promise<{
      organizationId: string;
      meetingId: string;
      transcriptId: string;
    }>;
  },
) {
  const { organizationId, meetingId, transcriptId } = await params;
  const format =
    new URL(request.url).searchParams.get("format") === "json"
      ? "json"
      : "markdown";
  const session = await currentSession();
  if (!session || session.organizationId !== organizationId) {
    const here = transcriptDownloadHref(
      organizationId,
      meetingId,
      transcriptId,
      format,
    );
    redirect(
      `/auth/sign-in?organization=${encodeURIComponent(organizationId)}&returnTo=${encodeURIComponent(here)}`,
    );
  }
  let upstream: Response;
  try {
    upstream = await fetch(
      meetingTranscriptDownloadUrl(
        organizationId,
        meetingId,
        transcriptId,
        format,
      ),
      {
        headers: { authorization: `Bearer ${session.accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      },
    );
  } catch {
    return text("Synaxis isn't answering. Try again in a moment.", 503);
  }
  if (!upstream.ok || !upstream.body) {
    return upstream.status === 404 || upstream.status === 403
      ? text("This transcript can't be found.", 404)
      : text("The transcript can't be read right now.", 503);
  }
  return new Response(upstream.body, {
    headers: {
      "content-type":
        format === "json"
          ? "application/json; charset=utf-8"
          : "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="transcript-${transcriptId}.${format === "json" ? "json" : "md"}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
