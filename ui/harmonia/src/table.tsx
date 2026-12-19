import Link from "next/link";
import type { ReactNode } from "react";

import { cardClass } from "./styles.js";

export interface Column<T> {
  key: string;
  label: string;
  /** The label is only for screen readers (a column of buttons). */
  hideLabel?: boolean;
  /** Numbers, and buttons, are on the right. */
  right?: boolean;
  /** Kept on one line (dates, amounts). */
  nowrap?: boolean;
  cell: (row: T) => ReactNode;
  /** A hint on the cell. */
  hint?: (row: T) => string | undefined;
}

/**
 * A table in a card; it scrolls sideways when there's no room. `footer` is
 * for paging (`Pager`). A `NameCell` with an `href` makes its whole row the link.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  minWidth = 480,
  footer,
}: {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** What it says without rows. */
  empty: ReactNode;
  /** In pixels: narrower than this, it scrolls. */
  minWidth?: number;
  footer?: ReactNode;
}) {
  return (
    <div className={`${cardClass} overflow-hidden`}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" style={{ minWidth }}>
          <thead>
            <tr className="border-b border-zinc-200 text-[11px] tracking-[0.15em] text-zinc-500 uppercase dark:border-zinc-800">
              {columns.map(({ key, label, hideLabel, right }) => (
                <th
                  key={key}
                  scope="col"
                  className={`px-4 py-4 font-semibold first:pl-6 last:pr-6 ${right ? "text-right" : ""}`}
                >
                  {hideLabel ? <span className="sr-only">{label}</span> : label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-6 py-12 text-center text-zinc-500"
                >
                  {empty}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="relative hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
                >
                  {columns.map(({ key, right, nowrap, cell, hint }) => (
                    <td
                      key={key}
                      title={hint?.(row)}
                      className={`px-4 py-3.5 text-zinc-600 first:pl-6 last:pr-6 dark:text-zinc-300 ${
                        right ? "text-right tabular-nums" : ""
                      } ${nowrap ? "whitespace-nowrap" : ""}`}
                    >
                      {cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {footer ? (
        <div className="flex items-center justify-between gap-3 border-t border-zinc-200 px-6 py-3.5 text-xs text-zinc-500 dark:border-zinc-800">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

/** What a row is about: its name, with an icon or avatar and a line under it. */
export function NameCell({
  name,
  detail,
  icon,
  href,
}: {
  name: ReactNode;
  detail?: ReactNode;
  icon?: ReactNode;
  /** Its page: the whole row is the link. */
  href?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      {icon}
      <div className="min-w-0">
        {href === undefined ? (
          <span className="font-medium text-zinc-900 dark:text-zinc-100">
            {name}
          </span>
        ) : (
          <Link
            href={href}
            className="font-medium text-zinc-900 after:absolute after:inset-0 dark:text-zinc-100"
          >
            {name}
          </Link>
        )}
        {detail ? (
          <p className="max-w-md truncate text-zinc-500">{detail}</p>
        ) : null}
      </div>
    </div>
  );
}

/** A cell without a value. */
export const None = ({ children = "—" }: { children?: ReactNode }) => (
  <span className="text-zinc-400 dark:text-zinc-600">{children}</span>
);
