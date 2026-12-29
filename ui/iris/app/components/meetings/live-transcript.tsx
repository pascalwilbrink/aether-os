"use client";

import { useEffect, useState } from "react";

import {
  LIVE_SEGMENTS_EVENT,
  offsetLabel,
  withLiveSegments,
  type LiveSegments,
  type Segment,
} from "@/lib/meeting-media";

/**
 * A call's live transcript as it's written (Synaxis's `segments` events,
 * which `LiveMeeting` passes on): the segments read with the page, then
 * each new one, the latest at the bottom. Its words are what people said,
 * shown as text.
 */
export function LiveTranscript({
  transcriptId,
  channelId,
  initial,
  names,
}: {
  transcriptId: string | null;
  channelId: string;
  initial: Segment[];
  /** Speakers' names by key, as mapped when the page was read. */
  names: Record<string, { name: string; confirmed: boolean }>;
}) {
  const [segments, setSegments] = useState(initial);
  useEffect(() => {
    const onSegments = (event: Event) => {
      const detail = (event as CustomEvent<LiveSegments>).detail;
      if (!detail || detail.channelId !== channelId) return;
      if (transcriptId && detail.transcriptId !== transcriptId) return;
      setSegments((now) => withLiveSegments(now, detail.items));
    };
    window.addEventListener(LIVE_SEGMENTS_EVENT, onSegments);
    return () => window.removeEventListener(LIVE_SEGMENTS_EVENT, onSegments);
  }, [transcriptId, channelId]);

  if (segments.length === 0) {
    return (
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Nothing said yet.
      </p>
    );
  }
  return (
    <ol
      className="max-h-80 space-y-1 overflow-y-auto rounded border border-zinc-200 p-3 text-sm dark:border-zinc-800"
      aria-live="polite"
    >
      {segments.map((segment) => {
        const speaker = segment.speakerKey
          ? names[segment.speakerKey]
          : undefined;
        return (
          <li key={segment.ordinal} className="flex gap-2">
            <span className="w-12 shrink-0 text-xs text-zinc-500 tabular-nums">
              {offsetLabel(segment.startMs)}
            </span>
            <span
              className={`shrink-0 font-medium ${speaker?.confirmed ? "" : "text-zinc-500"}`}
            >
              {speaker?.name ?? "Someone"}
            </span>
            <span className="whitespace-pre-wrap">{segment.text}</span>
          </li>
        );
      })}
    </ol>
  );
}
