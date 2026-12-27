import Link from "next/link";
import type { ReactNode } from "react";

import { AlertIcon, ArrowUpRightIcon } from "@aether-os/design";

import { Chip } from "./chip";

/**
 * The pieces of Atlas's read-only overviews of what's written in Iris
 * (Capabilities, Evaluations, Policies): the breadcrumb, the header with a
 * link to Iris, what needs attention, a tone chip and a table.
 */
export function PageTop({
  home,
  section,
  title,
  count,
  description,
  iris,
}: {
  home: string;
  section: string;
  title: string;
  count?: number;
  description: string;
  iris?: { href: string; label: string };
}) {
  return (
    <>
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-sm text-zinc-500"
      >
        <Link
          href={home}
          className="hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          {section}
        </Link>
        <span className="text-zinc-300 dark:text-zinc-700">/</span>
        <span className="text-zinc-900 dark:text-zinc-100">{title}</span>
      </nav>
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            {title}
            {count === undefined ? null : (
              <span className="text-base font-normal text-zinc-500">
                {count}
              </span>
            )}
          </h1>
          <p className="mt-2 max-w-3xl text-zinc-500">{description}</p>
        </div>
        {iris ? <IrisLink href={iris.href}>{iris.label}</IrisLink> : null}
      </header>
    </>
  );
}

/** A link out to the page in Iris where the thing is written. */
export function IrisLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-5 py-3 font-medium text-zinc-900 hover:border-zinc-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-100 dark:hover:border-zinc-500"
    >
      {children}
      <ArrowUpRightIcon width={16} height={16} />
    </a>
  );
}

/** A name linked to its page in Iris, opening there. */
export function OutLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className="font-medium text-zinc-900 hover:underline dark:text-zinc-100"
    >
      {children}
    </a>
  );
}

/** What needs an owner's or admin's attention, a sentence each; nothing when there's none. */
export function Attention({
  items,
}: {
  items: { key: string; text: string }[];
}) {
  if (items.length === 0) return null;
  return (
    <section
      aria-label="Needs attention"
      className="rounded-2xl border border-amber-200 bg-amber-50 px-6 py-4 dark:border-amber-900/60 dark:bg-amber-950/30"
    >
      <h2 className="flex items-center gap-2 font-medium text-amber-900 dark:text-amber-200">
        <AlertIcon width={16} height={16} />
        Needs attention ({items.length})
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-6 text-sm text-amber-900 dark:text-amber-200/90">
        {items.map((item) => (
          <li key={item.key}>{item.text}</li>
        ))}
      </ul>
    </section>
  );
}

const TONES = {
  good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  bad: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  info: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  muted: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
} as const;

export type Tone = keyof typeof TONES;

export function ToneChip({
  tone,
  children,
}: {
  tone: Tone;
  children: ReactNode;
}) {
  return <Chip classes={TONES[tone]}>{children}</Chip>;
}

/** A panel's table: headings, then rows of cells. */
export function Table({
  headings,
  children,
}: {
  headings: string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto border-t border-zinc-200 dark:border-zinc-800">
      <table className="w-full text-left text-sm">
        <thead className="text-xs tracking-wide text-zinc-500 uppercase">
          <tr>
            {headings.map((heading) => (
              <th key={heading} scope="col" className="px-6 py-3 font-medium">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function Cell({
  children,
  muted,
}: {
  children: ReactNode;
  muted?: boolean;
}) {
  return (
    <td
      className={`px-6 py-3.5 align-top ${muted ? "text-zinc-500" : "text-zinc-700 dark:text-zinc-300"}`}
    >
      {children}
    </td>
  );
}

/** Agents linked to their pages in Atlas, or a dash. */
export function AgentNames({
  agentsBase,
  agents,
  note,
}: {
  agentsBase: string;
  agents: { id: string; name: string }[];
  note?: (index: number) => ReactNode;
}) {
  if (agents.length === 0) return <span className="text-zinc-400">—</span>;
  return (
    <span className="flex flex-wrap gap-x-2 gap-y-1">
      {agents.map((agent, index) => (
        <span key={`${agent.id}:${index}`}>
          <Link href={`${agentsBase}/${agent.id}`} className="hover:underline">
            {agent.name}
          </Link>
          {note?.(index)}
          {index < agents.length - 1 ? "," : ""}
        </span>
      ))}
    </span>
  );
}

/** A service that didn't answer, said under what it would have filled in. */
export function Unavailable({ children }: { children: ReactNode }) {
  return <p className="text-sm text-zinc-500">{children}</p>;
}
