/** A card or a list on a page: give it its own padding. */
export const cardClass =
  "rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-panel";

/** A card that is a link. */
export const cardLinkClass = `${cardClass} group flex h-full flex-col p-6 transition-colors hover:border-violet-300 dark:hover:border-violet-500/40`;

/** A status pill's shape; its colours are a tone's (`toneClass`). */
export const pillClass =
  "inline-block shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-normal";

/** The colours of a status. */
export const toneClass = {
  neutral:
    "border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
  active:
    "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300",
  accent:
    "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300",
  waiting:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  good: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  bad: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300",
} as const;

export type Tone = keyof typeof toneClass;

/** A row of tabs, and one tab in it. */
export const tabsClass =
  "flex gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800";
export const tabClass = (current: boolean) =>
  `-mb-px shrink-0 border-b-2 px-4 py-3 ${
    current
      ? "border-violet-500 font-medium text-zinc-900 dark:text-zinc-100"
      : "border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-900 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
  }`;

/** A page's sections, listed beside them (`SectionNav`). */
export const sideNavClass =
  "flex gap-1 self-start overflow-x-auto text-sm lg:sticky lg:top-8 lg:flex-col";
export const sideLinkClass = (current: boolean) =>
  `shrink-0 rounded-lg px-3 py-2 ${
    current
      ? "bg-violet-50 font-medium text-violet-900 dark:bg-violet-500/15 dark:text-violet-100"
      : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100"
  }`;
