"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the page's data every few seconds while a run is running, so its steps move on by themselves. */
export function RefreshWhileRunning({
  running,
  everyMs = 4000,
}: {
  running: boolean;
  everyMs?: number;
}) {
  const router = useRouter();
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(timer);
  }, [running, everyMs, router]);
  return null;
}
