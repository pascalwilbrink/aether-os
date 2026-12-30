"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  endedStatus,
  eventKind,
  eventTime,
  hasDetails,
  isActive,
  mergeEvents,
  messageParts,
} from "@/lib/activity";
import type { ExecutionEvent, ExecutionEventPage } from "@/lib/api";

const LEVEL_CLASS = {
  info: "text-zinc-800 dark:text-zinc-200",
  warn: "text-amber-700 dark:text-amber-300",
  error: "text-red-700 dark:text-red-300",
} as const;

/**
 * An execution's activity (docs/tasks.md, Activity): the runner's steps,
 * model calls and tool calls, oldest first. While the execution runs it
 * follows Iris's stream of it (server-sent events); when it ends,
 * the page is refreshed (its status, artifacts and executions).
 */
export function ActivityTimeline({
  url,
  initial,
}: {
  url: string;
  initial: ExecutionEventPage;
}) {
  const router = useRouter();
  const [events, setEvents] = useState(initial.items);
  const [status, setStatus] = useState(initial.executionStatus);
  const [stale, setStale] = useState(false);
  const after = useRef(initial.nextAfter);
  const following = isActive(status);

  useEffect(() => {
    if (!following) {
      return;
    }
    // Hephaestus's stream through Iris's route; EventSource reconnects by
    // itself, resuming after the last ID it saw (Last-Event-ID).
    const source = new EventSource(`${url}/stream?after=${after.current}`);
    source.onopen = () => setStale(false);
    source.onerror = () => setStale(true);
    source.addEventListener("activity", (message) => {
      try {
        const event = JSON.parse(
          (message as MessageEvent).data as string,
        ) as ExecutionEvent;
        after.current = Math.max(after.current, event.sequence);
        setEvents((seen) => mergeEvents(seen, [event]));
      } catch {
        // Not ours to read.
      }
    });
    source.addEventListener("end", (message) => {
      source.close();
      const ended = endedStatus((message as MessageEvent).data as string);
      if (ended) setStatus(ended);
      router.refresh();
    });
    return () => source.close();
  }, [following, url, router]);

  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">
        {following ? (
          <>
            <span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
            Live
            {stale ? " (the connection dropped; reconnecting)" : ""}.
          </>
        ) : (
          `This execution is ${status}.`
        )}
      </p>
      {events.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Nothing yet.</p>
      ) : (
        <ol className="max-h-[32rem] space-y-1 overflow-auto rounded-md border border-zinc-200 p-2 font-mono text-xs dark:border-zinc-800">
          {events.map((event) => (
            <li key={event.sequence}>
              {hasDetails(event) ? (
                <details>
                  <summary
                    className={`cursor-pointer ${LEVEL_CLASS[event.level]}`}
                  >
                    <EventLine event={event} />
                  </summary>
                  <div className="mt-1 space-y-1 pl-20">
                    {event.text ? (
                      <Block label="Said" value={event.text} />
                    ) : null}
                    {event.input ? (
                      <Block label="Input" value={event.input} />
                    ) : null}
                    {event.output ? (
                      <Block label="Output" value={event.output} />
                    ) : null}
                  </div>
                </details>
              ) : (
                <div className={`pl-3 ${LEVEL_CLASS[event.level]}`}>
                  <EventLine event={event} />
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function EventLine({ event }: { event: ExecutionEventPage["items"][number] }) {
  return (
    <>
      <span className="text-zinc-500">{eventTime(event.createdAt)}</span>{" "}
      <span className="inline-block w-14 text-zinc-500">
        {eventKind(event)}
      </span>{" "}
      {messageParts(event.message).map((part, index) =>
        part.href ? (
          <a
            key={index}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            {part.text}
          </a>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function Block({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-zinc-500">{label}</span>
      <pre className="mt-0.5 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-zinc-100 p-2 dark:bg-zinc-900">
        {value}
      </pre>
    </div>
  );
}
