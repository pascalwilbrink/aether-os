import type { AgentEvent } from "@/lib/agents";
import { timeAgo } from "@/lib/dashboard";

import { Empty } from "./detail";

const DOT: Record<AgentEvent["kind"], string> = {
  created: "bg-violet-500",
  version: "bg-violet-400",
  published: "bg-emerald-500",
  archived: "bg-zinc-400",
};

/** What happened to an agent or council (`agentActivity`), each with when. */
export function EventList({
  events,
  now,
}: {
  events: AgentEvent[];
  now: Date;
}) {
  if (events.length === 0) return <Empty>Nothing yet.</Empty>;
  return (
    <ul className="space-y-5 px-6 pb-6">
      {events.map((event) => (
        <li key={event.key} className="flex items-start gap-3">
          <span
            className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[event.kind]}`}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-zinc-900 dark:text-zinc-100">
              {event.title}
            </span>
            <span className="block text-xs text-zinc-500">{event.detail}</span>
          </span>
          <time dateTime={event.at} className="shrink-0 text-xs text-zinc-500">
            {timeAgo(event.at, now)}
          </time>
        </li>
      ))}
    </ul>
  );
}
