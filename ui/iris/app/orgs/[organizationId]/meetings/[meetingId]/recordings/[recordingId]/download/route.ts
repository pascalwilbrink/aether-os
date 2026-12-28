import { redirect } from "next/navigation";

import { ApiError } from "@/lib/api/http";
import { meetingRecordingDownload } from "@/lib/api/synaxis";
import { currentSession } from "@/lib/auth/current";
import { recordingDownloadHref } from "@/lib/meeting-media";

const text = (body: string, status: number) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

/**
 * Downloads a meeting's recording: asks Synaxis for a fresh signed link
 * (Loculus's) with the person's own token (`meeting:read`, or
 * `org:meeting:read` outside a project) and sends the browser there.
 */
export async function GET(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{
      organizationId: string;
      meetingId: string;
      recordingId: string;
    }>;
  },
) {
  const { organizationId, meetingId, recordingId } = await params;
  const session = await currentSession();
  if (!session || session.organizationId !== organizationId) {
    const here = recordingDownloadHref(organizationId, meetingId, recordingId);
    redirect(
      `/auth/sign-in?organization=${encodeURIComponent(organizationId)}&returnTo=${encodeURIComponent(here)}`,
    );
  }
  try {
    const { url } = await meetingRecordingDownload(
      session.accessToken,
      organizationId,
      meetingId,
      recordingId,
    );
    return Response.redirect(url, 302);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      return error.status === 409
        ? text("This recording isn't available.", 409)
        : text("This recording can't be found.", 404);
    }
    return text(
      "Recordings can't be reached right now. Try again in a moment.",
      503,
    );
  }
}
