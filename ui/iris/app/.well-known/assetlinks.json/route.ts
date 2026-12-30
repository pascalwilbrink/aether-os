import { connection, NextResponse } from "next/server";

import { androidApp, assetLinks } from "@/lib/app-links";

/**
 * The Android app's Digital Asset Links (`lib/app-links.ts`), for its App
 * Links on Iris's host. Public, no session; a 404 while no app is
 * configured.
 */
export async function GET() {
  // Read at request time: the configuration is the deployment's.
  await connection();
  const app = androidApp();
  if (!app) {
    return new NextResponse(null, { status: 404 });
  }
  return NextResponse.json(assetLinks(app), {
    headers: { "cache-control": "public, max-age=3600" },
  });
}
