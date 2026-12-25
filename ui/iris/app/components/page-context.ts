"use client";

import { createElement, useCallback, useEffect, useSyncExternalStore } from "react";

/**
 * What the page shows the person, for the copilot (docs/interaction.md,
 * "Built: the copilot"): pages publish it here with `usePageContext`, and
 * the copilot, which sits beside the page rather than around it, reads it
 * all with `usePageContexts` and sends it as the run's context.
 */

type Entry = { description: string; value: Record<string, unknown> };

let entries: readonly Entry[] = [];
const listeners = new Set<() => void>();

function publish(next: readonly Entry[]) {
  entries = next;
  for (const listener of listeners) listener();
}

/** Publishes one piece of what the page shows, while the page shows it. */
export function usePageContext(description: string, value: Record<string, unknown>) {
  const serialized = JSON.stringify(value);
  useEffect(() => {
    const entry = { description, value: JSON.parse(serialized) as Record<string, unknown> };
    publish([...entries, entry]);
    return () => publish(entries.filter((current) => current !== entry));
  }, [description, serialized]);
}

/** Everything the page publishes now. */
export function usePageContexts(): readonly Entry[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => entries,
    () => entries,
  );
}

/** What a page shows the person, for the copilot (a Server Component can render it). */
export function CopilotPageContext({
  description,
  value,
}: {
  description: string;
  value: Record<string, unknown>;
}) {
  usePageContext(description, value);
  return null;
}

// --- Where a page wants the copilot inline (docs/interaction.md) ---

let slot: HTMLElement | null = null;
const slotListeners = new Set<() => void>();

function setSlot(next: HTMLElement | null) {
  slot = next;
  for (const listener of slotListeners) listener();
}

/**
 * A place in the page for the copilot's conversation (the task page has
 * one): while it's shown, the copilot renders there instead of in its
 * sidebar, still one conversation.
 */
export function InlineCopilotSlot({ className }: { className?: string }) {
  const ref = useCallback((element: HTMLDivElement | null) => {
    if (element) {
      setSlot(element);
      return () => {
        if (slot === element) setSlot(null);
      };
    }
  }, []);
  return createElement("div", { ref, className });
}

/** The page's place for the copilot, if it has one now. */
export function useInlineCopilotSlot(): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => {
      slotListeners.add(listener);
      return () => slotListeners.delete(listener);
    },
    () => slot,
    () => null,
  );
}
