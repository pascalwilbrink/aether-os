import Link from "next/link";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { ArrowRightIcon, ChevronRightIcon } from "./icons.js";
import { tabClass, tabsClass } from "./styles.js";

/**
 * The building blocks of a detail page (a department, a team): the way back,
 * the header, the totals, the tabs (`?tab=`), panels and rows of links.
 */

type IconType = ComponentType<SVGProps<SVGSVGElement>>;

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
    >
      <ArrowRightIcon width={16} height={16} className="rotate-180" />
      {label}
    </Link>
  );
}

/** "Active" with a dot, or "Archived". */
export function StatusBadge({ status }: { status: "active" | "archived" }) {
  return status === "active" ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium tracking-normal text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
      <span className="size-1.5 rounded-full bg-emerald-500" />
      Active
    </span>
  ) : (
    <span className="rounded-full border border-zinc-200 bg-zinc-100 px-3 py-1 text-xs font-medium tracking-normal text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
      Archived
    </span>
  );
}

export function DetailHeader({
  Icon,
  tint,
  name,
  status,
  badge,
  description,
  meta,
  action,
}: {
  Icon: IconType;
  tint: string;
  name: string;
  status: "active" | "archived";
  /** In place of the status badge (a project's health). */
  badge?: ReactNode;
  description: string;
  /** Small facts under the description ("Engineering · Managed by Polis"). */
  meta?: string[];
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-6">
      <div className="flex items-start gap-5">
        <span
          className={`flex size-16 shrink-0 items-center justify-center rounded-2xl ${tint}`}
        >
          <Icon width={28} height={28} />
        </span>
        <div>
          <h1 className="flex flex-wrap items-center gap-3 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            {name}
            {badge ?? <StatusBadge status={status} />}
          </h1>
          <p className="mt-2 text-zinc-500">
            {description || <span className="italic">No description</span>}
          </p>
          {meta && meta.length > 0 ? (
            <p className="mt-2 text-sm text-zinc-400 dark:text-zinc-500">
              {meta.join(" · ")}
            </p>
          ) : null}
        </div>
      </div>
      {action}
    </header>
  );
}

export function StatTiles({
  stats,
}: {
  stats: readonly {
    label: string;
    value: string | number;
    /** A few words beside the value ("2 at risk"). */
    detail?: string;
    title?: string;
    Icon?: IconType;
    /** The value's colour, when it says something (amber for drafts). */
    valueClass?: string;
  }[];
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {stats.map(({ label, value, detail, title, Icon, valueClass }) => (
        <div
          key={label}
          title={title}
          className="flex items-center gap-4 rounded-2xl border border-zinc-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-panel"
        >
          {Icon ? (
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800/80 dark:text-zinc-400">
              <Icon />
            </span>
          ) : null}
          <div className="min-w-0">
            <p className="text-sm text-zinc-500">{label}</p>
            <p className="mt-0.5 flex items-baseline gap-2">
              <span
                className={`text-2xl font-bold ${valueClass ?? "text-zinc-900 dark:text-zinc-50"}`}
              >
                {value}
              </span>
              {detail ? (
                <span className="truncate text-xs text-zinc-500">{detail}</span>
              ) : null}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Tabs as links (`?tab=`); a tab marked `soon` is shown without a link. */
export function Tabs({
  label,
  tabs,
  current,
  base,
}: {
  label: string;
  tabs: readonly { key: string; label: string; soon?: boolean }[];
  current: string;
  /** The page's path; the first tab is the page itself. */
  base: string;
}) {
  return (
    <nav aria-label={label} className={tabsClass}>
      {tabs.map((entry, index) =>
        entry.soon ? (
          <span
            key={entry.key}
            title={`${entry.label}: coming soon`}
            className="flex shrink-0 cursor-default items-center gap-2 px-4 py-3 text-zinc-400 dark:text-zinc-600"
          >
            {entry.label}
            <span className="rounded border border-zinc-200 px-1 text-[10px] tracking-wide uppercase dark:border-zinc-800">
              Soon
            </span>
          </span>
        ) : (
          <Link
            key={entry.key}
            href={index === 0 ? base : `${base}?tab=${entry.key}`}
            scroll={false}
            aria-current={current === entry.key ? "page" : undefined}
            className={tabClass(current === entry.key)}
          >
            {entry.label}
          </Link>
        ),
      )}
    </nav>
  );
}

export function Panel({
  title,
  description,
  aside,
  children,
}: {
  title: string;
  description?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-panel">
      <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
        <div>
          <h2 className="font-medium text-zinc-900 dark:text-zinc-100">
            {title}
          </h2>
          {description ? (
            <p className="mt-1 text-sm text-zinc-500">{description}</p>
          ) : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A link in a panel's top corner ("View all →"). */
export function PanelLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      className="inline-flex shrink-0 items-center gap-1.5 text-sm text-violet-600 hover:text-violet-500 dark:text-violet-400"
    >
      {children}
      <ArrowRightIcon width={14} height={14} />
    </Link>
  );
}

export function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
      {children}
    </span>
  );
}

/** What a panel says when it has nothing to list. */
export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="border-t border-zinc-200 px-6 py-10 text-center text-sm text-zinc-500 dark:border-zinc-800">
      {children}
    </p>
  );
}

export interface RowItem {
  key: string;
  href: string;
  /** An icon, or initials. */
  icon: ReactNode;
  tint: string;
  round?: boolean;
  title: string;
  detail: string;
  aside?: ReactNode;
}

/** A panel's list of links (people, teams, projects). */
export function Rows({ items, empty }: { items: RowItem[]; empty: string }) {
  if (items.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {items.map((item) => (
        <li key={item.key}>
          <Link
            href={item.href}
            className="flex items-center gap-4 px-6 py-3.5 hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
          >
            <RowIcon icon={item.icon} tint={item.tint} round={item.round} />
            <RowText title={item.title} detail={item.detail} />
            <span className="flex shrink-0 items-center gap-3 text-sm text-zinc-500">
              {item.aside}
            </span>
            <ChevronRightIcon
              width={16}
              height={16}
              className="shrink-0 text-zinc-400"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function RowIcon({
  icon,
  tint,
  round,
}: {
  icon: ReactNode;
  tint: string;
  round?: boolean;
}) {
  return (
    <span
      className={`flex size-10 shrink-0 items-center justify-center text-xs font-semibold ${
        round ? "rounded-full" : "rounded-xl"
      } ${tint}`}
    >
      {icon}
    </span>
  );
}

export function RowText({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium text-zinc-900 dark:text-zinc-100">
        {title}
      </span>
      <span className="block truncate text-sm text-zinc-500">{detail}</span>
    </span>
  );
}

/** A label–value list (a department's slug, when it was made). */
export function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-zinc-200 border-t border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
      {facts.map(([label, value]) => (
        <div
          key={label}
          className="flex items-center justify-between gap-4 py-3.5"
        >
          <dt className="text-zinc-500">{label}</dt>
          <dd className="text-right text-zinc-900 dark:text-zinc-100">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The usual date format: "Nov 26, 2026". */
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** A detail page's loading state. */
export function DetailSkeleton({ label }: { label: string }) {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div className="space-y-8" aria-busy="true" aria-label={label}>
      <div className={`h-6 w-32 ${block}`} />
      <div className={`h-20 w-[28rem] max-w-full ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-20 ${block}`} />
        ))}
      </div>
      <div className={`h-12 ${block}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className={`h-72 ${block}`} />
        <div className={`h-72 ${block}`} />
      </div>
    </div>
  );
}
