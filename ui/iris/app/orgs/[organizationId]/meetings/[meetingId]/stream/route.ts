import { meetingStreamUrl } from "@/lib/api/synaxis";
import { currentSession } from "@/lib/auth/current";

/**
 * A meeting's changes as server-sent events, for its page to follow
 * (`live-meeting.tsx`): Synaxis's stream, asked with the person's own token
 * (`meeting:read`, or `org:meeting:read` outside a project) and passed on
 * as it comes, `Last-Event-ID` included so a reconnect resumes.
 */
export async function GET(
  request: Request,
  {
    params,
  }: { params: Promise<{ organizationId: string; meetingId: string }> },
) {
  const { organizationId, meetingId } = await params;
  const session = await currentSession();
  if (!session || session.organizationId !== organizationId) {
    return Response.json(
      { detail: "Sign in again to follow this meeting." },
      { status: 401 },
    );
  }
  const lastEventId = request.headers.get("last-event-id");
  let upstream: Response;
  try {
    upstream = await fetch(meetingStreamUrl(organizationId, meetingId), {
      headers: {
        authorization: `Bearer ${session.accessToken}`,
        accept: "text/event-stream",
        ...(lastEventId ? { "last-event-id": lastEventId } : {}),
      },
      cache: "no-store",
      // Ends with the browser's request (the page closed or navigated away).
      signal: request.signal,
    });
  } catch {
    return Response.json(
      { detail: "Synaxis isn't answering." },
      { status: 503 },
    );
  }
  if (!upstream.ok || !upstream.body) {
    return Response.json(
      { detail: `Synaxis answered ${upstream.status}.` },
      { status: upstream.status >= 500 ? 503 : upstream.status },
    );
  }
  return new Response(upstream.body, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}
