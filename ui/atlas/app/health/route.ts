import { connection, NextResponse } from "next/server";

import { config } from "@/lib/config";
import { probe, summarize } from "@/lib/health";

/**
 * Atlas's health (`docs/engineering.md`, Health checks): whether Pistis and
 * Polis run (their `/health/live`). `503` without Pistis.
 */
export async function GET() {
  // Answered at request time, never prerendered.
  await connection();
  const [pistis, polis] = await Promise.all([
    probe(config.pistisUrl, true),
    probe(config.polisUrl, false),
  ]);
  const health = summarize({ pistis, polis });
  return NextResponse.json(health, {
    status: health.status === "down" ? 503 : 200,
    headers: { "cache-control": "no-store" },
  });
}
