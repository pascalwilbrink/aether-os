"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "./icons.js";

const button =
  "rounded-lg border border-zinc-200 p-1.5 hover:bg-zinc-100 disabled:opacity-40 disabled:hover:bg-transparent dark:border-zinc-800 dark:hover:bg-zinc-800";

/** A table's footer for rows paged in the browser (`pageOf`). */
export function Pager({
  shown,
  total,
  onPage,
}: {
  shown: { items: readonly unknown[]; page: number; pages: number };
  /** How many rows match. */
  total: number;
  onPage: (page: number) => void;
}) {
  return (
    <>
      <span>
        Showing {shown.items.length} of {total}{" "}
        {total === 1 ? "record" : "records"}
      </span>
      <div className="flex items-center gap-2">
        {shown.pages > 1 ? (
          <span>
            Page {shown.page + 1} of {shown.pages}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => onPage(shown.page - 1)}
          disabled={shown.page === 0}
          aria-label="Previous page"
          className={button}
        >
          <ChevronLeftIcon width={16} height={16} />
        </button>
        <button
          type="button"
          onClick={() => onPage(shown.page + 1)}
          disabled={shown.page >= shown.pages - 1}
          aria-label="Next page"
          className={button}
        >
          <ChevronRightIcon width={16} height={16} />
        </button>
      </div>
    </>
  );
}
