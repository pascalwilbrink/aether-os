"use server";

import { revalidatePath } from "next/cache";

import { reindexKnowledge, reindexKnowledgeResource } from "@/lib/api/episteme";
import { messageOf } from "@/lib/api/messages";
import { requireAdmin } from "@/lib/auth/current";
import { plural } from "@/lib/lists";
import { orgPath } from "@/lib/pages";

/** What a re-index button says afterwards. */
export interface ReindexState {
  error?: string;
  message?: string;
}

/** Asks Seshat to index the organization's knowledge again: what failed, or all of it. */
export async function reindexAction(
  organizationId: string,
  only: "failed" | "all",
): Promise<ReindexState> {
  const path = orgPath(organizationId, "/knowledge");
  const { accessToken } = await requireAdmin(organizationId, path);
  try {
    const { requested, truncated } = await reindexKnowledge(
      accessToken,
      organizationId,
      only,
    );
    revalidatePath(path, "layout");
    return {
      message:
        requested === 0
          ? "Nothing to index again."
          : `Asked Seshat to index ${plural(requested, "version", "versions")} again${truncated ? " (the oldest first: ask again for the rest)" : ""}.`,
    };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

/** Asks Seshat to index one resource's published version again. */
export async function reindexResourceAction(
  organizationId: string,
  resourceId: string,
  version: number,
): Promise<ReindexState> {
  const path = orgPath(organizationId, "/knowledge");
  const { accessToken } = await requireAdmin(
    organizationId,
    `${path}/${resourceId}`,
  );
  try {
    await reindexKnowledgeResource(
      accessToken,
      organizationId,
      resourceId,
      version,
    );
    revalidatePath(path, "layout");
    return { message: "Asked Seshat to index it again." };
  } catch (error) {
    return { error: messageOf(error) };
  }
}
