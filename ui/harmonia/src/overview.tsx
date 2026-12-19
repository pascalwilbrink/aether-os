import Link from "next/link";
import type { ReactNode } from "react";

import { pillClass, toneClass, type Tone } from "./styles.js";

/** The parts of an overview page around its cards or table. */

/** Where a page is: links to what's above it, then the page itself. */
export function Breadcrumbs({
  items,
}: {
  items: readonly { label: string; href?: string }[];
}) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="flex items-center gap-2 text-sm text-zinc-500"
    >
      {items.map(({ label, href }, index) => (
        <span key={label} className="contents">
          {index > 0 ? (
            <span className="text-zinc-300 dark:text-zinc-700">/</span>
          ) : null}
          {href === undefined ? (
            <span
              className={
                index === items.length - 1
                  ? "text-zinc-900 dark:text-zinc-100"
                  : undefined
              }
            >
              {label}
            </span>
          ) : (
            <Link
              href={href}
              className="hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              {label}
            </Link>
          )}
        </span>
      ))}
    </nav>
  );
}

/** A list's search box and filters, and how many match. */
export function ListToolbar({
  count,
  children,
}: {
  count: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {children}
      <span className="text-sm text-zinc-500">{count}</span>
    </div>
  );
}

/** In place of cards: none yet, or none match. */
export function NoItems({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 px-6 py-14 text-center text-sm text-zinc-500 dark:border-zinc-700">
      {children}
    </div>
  );
}

/** A status, in its tone's colours. */
export function Pill({
  tone,
  hint,
  dot = false,
  children,
}: {
  tone: Tone;
  hint?: string;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <span title={hint} className={`${pillClass} ${toneClass[tone]}`}>
      {dot ? (
        <span className="mr-1.5 inline-block size-1.5 rounded-full bg-current align-middle" />
      ) : null}
      {children}
    </span>
  );
}

/** How far something is, from 0 to 100. */
export function ProgressBar({
  percent,
  label,
  tone = "accent",
}: {
  percent: number;
  label: string;
  tone?: "accent" | "good" | "waiting" | "bad";
}) {
  const colour = {
    accent: "bg-violet-500",
    good: "bg-emerald-500",
    waiting: "bg-amber-500",
    bad: "bg-red-600",
  }[tone];
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div
        className={`h-full rounded-full ${colour}`}
        style={{ width: `${Math.min(100, percent)}%` }}
      />
    </div>
  );
}

/** An overview page's loading state: its header, totals, and cards or a table. */
export function OverviewSkeleton({
  label,
  totals = true,
  cards = false,
}: {
  label: string;
  totals?: boolean;
  cards?: boolean;
}) {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div className="space-y-6" aria-busy="true" aria-label={label}>
      <div className={`h-20 w-96 max-w-full ${block}`} />
      {totals ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`h-20 ${block}`} />
          ))}
        </div>
      ) : null}
      <div className={`h-12 ${block}`} />
      {cards ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`h-72 ${block}`} />
          ))}
        </div>
      ) : (
        <div className={`h-96 ${block}`} />
      )}
    </div>
  );
}
