import "server-only";

import { config } from "./config";

/**
 * Pages that moved to Atlas, where an organization's owners and admins
 * manage it: the organization's budget and model keys (Models & providers)
 * and its tool servers (Capabilities). Iris's old addresses redirect there,
 * so links from before (Kerykes's budget notifications, the tour,
 * bookmarks) keep working.
 */
export function atlasRedirect(path: string): Response {
  return Response.redirect(new URL(path, config.atlasUrl), 307);
}
