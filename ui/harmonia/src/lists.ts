/**
 * Pure helpers for lists read whole and searched, filtered and paged in the
 * browser. Also at `@aether-os/harmonia/lists`, without React or Next.js.
 */

/** One page of rows (0-based), with how many pages there are (at least one). */
export function pageOf<T>(rows: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(0, page), pages - 1);
  return {
    items: rows.slice(current * size, current * size + size),
    page: current,
    pages,
  };
}

const TINTS = [
  "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300",
  "bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300",
  "bg-cyan-100 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-300",
  "bg-pink-100 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300",
  "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
  "bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
];

/** A colour of its own for each thing in a list, the same on every visit. */
export function tintOf(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TINTS[hash % TINTS.length];
}

/** "1 team", "3 teams". */
export const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * The tab a `?tab=` asks for: one that exists and is built (not `soon`),
 * else the first.
 */
export function tabFrom<K extends string>(
  tabs: readonly { key: K; soon?: boolean }[],
  value: string | string[] | undefined,
): K {
  const tab = tabs.find((entry) => entry.key === value);
  return tab && !tab.soon ? tab.key : tabs[0].key;
}

/** Up to two initials, for an avatar: "Ada Lovelace" → "AL", "acme" → "A". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters =
    words.length === 1 ? words[0][0] : words[0][0] + words[words.length - 1][0];
  return letters.toUpperCase();
}
