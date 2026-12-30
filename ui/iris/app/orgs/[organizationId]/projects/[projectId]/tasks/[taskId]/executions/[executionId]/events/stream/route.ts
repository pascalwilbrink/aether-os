import { executionEventsStreamUrl } from "@/lib/api/hephaestus";
import { currentSession } from "@/lib/auth/current";

/**
 * An execution's activity as server-sent events (docs/tasks.md, Activity),
 * for the task page to follow while it runs (`activity-timeline.tsx`):
 * Hephaestus's stream, asked with the person's own token (`task:read`) and
 * passed on as it comes, `Last-Event-ID` and `?after=` included so a
 * reconnect resumes where it stopped.
 */
export async function GET(
  request: Request,
  {
    params,
  }: {
    params: Promise<{
      organizationId: string;
      projectId: string;
      taskId: string;
      executionId: string;
    }>;
  },
) {
  const { organizationId, projectId, taskId, executionId } = await params;
  const session = await currentSession();
  if (!session || session.organizationId !== organizationId) {
    return Response.json(
      { detail: "Sign in again to follow this task." },
      { status: 401 },
    );
  }
  const url = executionEventsStreamUrl(
    organizationId,
    projectId,
    taskId,
    executionId,
  );
  const after = Number.parseInt(
    new URL(request.url).searchParams.get("after") ?? "",
    10,
  );
  if (Number.isSafeInteger(after) && after > 0) {
    url.searchParams.set("after", String(after));
  }
  const lastEventId = request.headers.get("last-event-id");
  let upstream: Response;
  try {
    upstream = await fetch(url, {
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
      { detail: "Hephaestus isn't answering." },
      { status: 503 },
    );
  }
  if (!upstream.ok || !upstream.body) {
    return Response.json(
      { detail: `Hephaestus answered ${upstream.status}.` },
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
