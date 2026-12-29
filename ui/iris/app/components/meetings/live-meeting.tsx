"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { LIVE_SEGMENTS_EVENT } from "@/lib/meeting-media";

/**
 * Follows a meeting's changes (Iris's stream route, Synaxis's server-sent
 * events) and refreshes the page when one comes, so everyone looking at it
 * sees the same meeting, and passes a live transcript's new words on to
 * `LiveTranscript` (`LIVE_SEGMENTS_EVENT`). The first event is the meeting as it is, already
 * on the page; the browser reconnects by itself, resuming after the last
 * change it saw.
 */
export function LiveMeeting({ streamPath }: { streamPath: string }) {
  const router = useRouter();
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const source = new EventSource(streamPath);
    let timer: ReturnType<typeof setTimeout> | undefined;
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    // A live transcript's words: passed on to `LiveTranscript`, no refresh.
    source.addEventListener("segments", (event) => {
      try {
        const detail = JSON.parse((event as MessageEvent).data as string);
        window.dispatchEvent(new CustomEvent(LIVE_SEGMENTS_EVENT, { detail }));
      } catch {
        // Not ours to read.
      }
    });
    source.addEventListener("meeting", (event) => {
      // Changes have an ID; the snapshot sent first has none.
      if (!(event as MessageEvent).lastEventId) return;
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 200);
    });
    return () => {
      clearTimeout(timer);
      source.close();
    };
  }, [streamPath, router]);
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs text-zinc-500"
      title={
        connected
          ? "Changes others make appear here as they happen."
          : "Not following changes right now; reload to see the latest."
      }
    >
      <span
        className={`h-2 w-2 rounded-full ${connected ? "bg-emerald-500" : "bg-zinc-400"}`}
      />
      {connected ? "Live" : "Not live"}
    </span>
  );
}
