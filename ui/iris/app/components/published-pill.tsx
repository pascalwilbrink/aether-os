import { pillClass, toneClass } from "@aether-os/harmonia";

/** Whether an agent or council can run: it has a published version, or none. */
export function PublishedPill({
  archived,
  published,
}: {
  archived: boolean;
  published: boolean;
}) {
  const [label, tone] = archived
    ? (["Archived", "neutral"] as const)
    : published
      ? (["Published", "good"] as const)
      : (["No published version", "waiting"] as const);
  return <span className={`${pillClass} ${toneClass[tone]}`}>{label}</span>;
}
