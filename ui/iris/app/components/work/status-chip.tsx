import { workStatus, type WorkItemStatus } from "@/lib/work";

/** A work item's status as a coloured chip. */
export function WorkStatusChip({ status }: { status: WorkItemStatus }) {
  const { label, classes } = workStatus(status);
  return (
    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${classes}`}>
      {label}
    </span>
  );
}
