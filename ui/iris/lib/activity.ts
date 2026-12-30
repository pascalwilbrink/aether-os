import type { ExecutionEvent, ExecutionEventPage } from "@/lib/api";

/** Whether an execution can still do something (its activity can grow). */
export function isActive(
  status: ExecutionEventPage["executionStatus"],
): boolean {
  return status === "provisioning" || status === "running";
}

/** Events seen so far plus new ones: each once, in order. */
export function mergeEvents(
  seen: ExecutionEvent[],
  incoming: ExecutionEvent[],
): ExecutionEvent[] {
  const bySequence = new Map(seen.map((event) => [event.sequence, event]));
  for (const event of incoming) {
    bySequence.set(event.sequence, event);
  }
  return [...bySequence.values()].sort((a, b) => a.sequence - b.sequence);
}

/** A short label for an event's kind. */
export function eventKind(event: ExecutionEvent): string {
  switch (event.type) {
    case "model_call":
      return "Model";
    case "tool_call_started":
    case "tool_call":
      return "Tool";
    default:
      return "Runner";
  }
}

/** The time of day an event happened (hours, minutes, seconds), in UTC. */
export function eventTime(createdAt: string): string {
  return new Date(createdAt).toISOString().slice(11, 19);
}

/** Whether an event has more to show than its line. */
export function hasDetails(event: ExecutionEvent): boolean {
  return Boolean(event.input || event.output || event.text);
}

/** A Claude Code session's address, as a routine's run logs it (`docs/routines.md`). */
const CLAUDE_CODE_SESSION = /https:\/\/claude\.ai\/code\/[A-Za-z0-9_\-/?=&.]+/g;

/**
 * A log message as text and links: only Claude Code sessions' addresses
 * become links (the rest is shown as written, never as a link).
 */
export function messageParts(
  message: string,
): { text: string; href?: string }[] {
  const parts: { text: string; href?: string }[] = [];
  let last = 0;
  for (const match of message.matchAll(CLAUDE_CODE_SESSION)) {
    const start = match.index;
    if (start > last) parts.push({ text: message.slice(last, start) });
    parts.push({ text: match[0], href: match[0] });
    last = start + match[0].length;
  }
  if (last < message.length) parts.push({ text: message.slice(last) });
  return parts;
}

/** What a stream's `event: end` carries: how the execution ended. */
export function endedStatus(
  data: string,
): ExecutionEventPage["executionStatus"] | null {
  try {
    const parsed = JSON.parse(data) as { executionStatus?: unknown };
    return typeof parsed.executionStatus === "string"
      ? (parsed.executionStatus as ExecutionEventPage["executionStatus"])
      : null;
  } catch {
    return null;
  }
}
