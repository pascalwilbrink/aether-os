import type { Publication } from "@/lib/agents";

const STYLE: Record<
  Publication,
  { label: string; className: string; hint: string }
> = {
  published: {
    label: "Published",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
    hint: "A version is published: it can run",
  },
  draft: {
    label: "Draft only",
    className:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
    hint: "Only drafts: publish one so it can run",
  },
  none: {
    label: "No versions",
    className:
      "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300",
    hint: "No version yet: write one so it can run",
  },
};

/** Whether an agent or council has a published version (it can run), only drafts, or none. */
export function PublicationBadge({
  publication,
}: {
  publication: Publication;
}) {
  const { label, className, hint } = STYLE[publication];
  return (
    <span
      title={hint}
      className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium tracking-normal ${className}`}
    >
      {label}
    </span>
  );
}
