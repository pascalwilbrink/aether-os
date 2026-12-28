import { meetingStatus, type MeetingStatus } from "@/lib/meetings";

/** A meeting's status as a coloured chip. */
export function MeetingStatusChip({ status }: { status: MeetingStatus }) {
  const { label, classes } = meetingStatus(status);
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${classes}`}>
      {label}
    </span>
  );
}
