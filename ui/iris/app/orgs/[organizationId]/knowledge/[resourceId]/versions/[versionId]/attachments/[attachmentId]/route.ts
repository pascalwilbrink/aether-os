import { redirect } from "next/navigation";

import { knowledgeAttachmentDownload } from "@/lib/api/episteme";
import { ApiError } from "@/lib/api/http";
import { currentSession } from "@/lib/auth/current";

/**
 * Downloads a file attached to a knowledge version: Episteme checks the
 * person may read the resource and asks Loculus for a fresh signed URL,
 * where the browser is sent. The file comes as an attachment.
 */
export async function GET(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{
      organizationId: string;
      resourceId: string;
      versionId: string;
      attachmentId: string;
    }>;
  },
) {
  const { organizationId, resourceId, versionId, attachmentId } = await params;
  const here = `/orgs/${organizationId}/knowledge/${resourceId}/versions/${versionId}/attachments/${attachmentId}`;
  const session = await currentSession();
  if (!session || session.organizationId !== organizationId) {
    redirect(
      `/auth/sign-in?organization=${encodeURIComponent(organizationId)}&returnTo=${encodeURIComponent(here)}`,
    );
  }
  const text = (body: string, status: number) =>
    new Response(body, {
      status,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  try {
    const { url } = await knowledgeAttachmentDownload(
      session.accessToken,
      organizationId,
      resourceId,
      versionId,
      attachmentId,
    );
    return Response.redirect(url, 302);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      return error.status === 409
        ? text("This file isn't uploaded yet.", 409)
        : text("This file can't be found.", 404);
    }
    return text(
      "Files can't be reached right now. Try again in a moment.",
      503,
    );
  }
}
