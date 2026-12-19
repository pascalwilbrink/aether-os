import Link from "next/link";
import type { ReactNode } from "react";

import { BackLink } from "./detail.js";
import { Breadcrumbs, NoItems } from "./overview.js";
import { cardClass, cardLinkClass } from "./styles.js";

/** A page's title, with what it's about and its actions beside it. */
export function PageHeader({
  title,
  count,
  description,
  back,
  breadcrumbs,
  children,
}: {
  title: string;
  /** How many the page lists. */
  count?: number;
  description?: ReactNode;
  back?: { href: string; label: string };
  /** What's above the page, then the page. */
  breadcrumbs?: readonly { label: string; href?: string }[];
  children?: ReactNode;
}) {
  return (
    <div className="space-y-4">
      {breadcrumbs ? <Breadcrumbs items={breadcrumbs} /> : null}
      {back ? <BackLink {...back} /> : null}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="max-w-3xl min-w-0">
          <h1 className="flex items-baseline gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            {title}
            {count === undefined ? null : (
              <span className="text-base font-normal text-zinc-500">
                {count}
              </span>
            )}
          </h1>
          {description ? (
            <p className="mt-2 text-zinc-500">{description}</p>
          ) : null}
        </div>
        {children ? (
          <div className="flex shrink-0 flex-wrap gap-2">{children}</div>
        ) : null}
      </div>
    </div>
  );
}

/** A page of its own for adding something: the way back, what it's for, and the form. */
export function FormPage({
  title,
  description,
  back,
  children,
}: {
  title: string;
  description?: ReactNode;
  back: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader title={title} description={description} back={back} />
      <div className={`${cardClass} p-6`}>{children}</div>
    </div>
  );
}

export interface CardItem {
  key: string;
  href: string;
  title: string;
  /** The title is a name used in code (a skill's, a tool server's). */
  mono?: boolean;
  badge?: ReactNode;
  description?: ReactNode;
  /** Small facts at the bottom of the card. */
  meta?: ReactNode;
}

/** An overview page's cards, each a link, or what to say when there are none. */
export function CardGrid({
  items,
  empty,
}: {
  items: CardItem[];
  empty: ReactNode;
}) {
  if (items.length === 0) {
    return <NoItems>{empty}</NoItems>;
  }
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {items.map((item) => (
        <li key={item.key}>
          <Link href={item.href} className={`${cardLinkClass} gap-3`}>
            <span className="flex items-start justify-between gap-3">
              <span
                className={`min-w-0 font-medium break-words text-zinc-900 dark:text-zinc-100 ${item.mono ? "font-mono" : ""}`}
              >
                {item.title}
              </span>
              {item.badge}
            </span>
            {item.description ? (
              <span className="line-clamp-3 text-sm text-zinc-500">
                {item.description}
              </span>
            ) : null}
            {item.meta ? (
              <span className="mt-auto border-t border-zinc-200 pt-3 text-xs break-words text-zinc-500 dark:border-zinc-800">
                {item.meta}
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** One choice of a list's filter, as a link. */
export function FilterChip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={`rounded-full border px-2.5 py-1 text-xs ${
        active
          ? "border-violet-600 bg-violet-600 text-white"
          : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-panel dark:text-zinc-400 dark:hover:border-zinc-700"
      }`}
    >
      {children}
    </Link>
  );
}

/** A titled part of a page. */
export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{title}</h2>
      {children}
    </section>
  );
}

/** A bordered box (a form, a list). */
export function Card({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      {children}
    </div>
  );
}

/** "Archived", for what no longer takes changes. */
export function ArchivedBadge({ status }: { status: string }) {
  return status === "archived" ? (
    <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
      Archived
    </span>
  ) : null;
}

/** A list of links (people, teams, departments), or what to say when empty. */
export function LinkList({
  items,
  empty,
}: {
  items: { id: string; href: string; label: string; detail?: ReactNode }[];
  empty: string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-zinc-500">{empty}</p>;
  }
  return (
    <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
      {items.map((item) => (
        <li key={item.id}>
          <Link
            href={item.href}
            className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
          >
            <span className="font-medium">{item.label}</span>
            {item.detail ? (
              <span className="text-right text-sm text-zinc-500">
                {item.detail}
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** What to show while a page's data loads. */
export function Loading() {
  return <p className="text-zinc-500">Loading…</p>;
}
