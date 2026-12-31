/**
 * Exporting the organization's data (`docs/export.md`): what Settings shows
 * of Polis's exports.
 */

/** Only what this file reads of Polis's `OrganizationExportResponse`. */
export interface ExportState {
  status: "requested" | "ready" | "failed" | "expired" | "cancelled";
  failureReason: string | null;
  parts: {
    service: string;
    status: "pending" | "completed" | "failed";
    reason: string | null;
  }[];
}

const STATUS: Record<ExportState["status"], string> = {
  requested: "Being written",
  ready: "Ready",
  failed: "Failed",
  expired: "Expired",
  cancelled: "Cancelled",
};

const FAILURE: Record<string, string> = {
  "part-failed": "a service couldn't write its part",
  "timed-out": "a service didn't answer in time",
  "organization-deleted": "the organization was deleted",
};

/** One line on where an export stands. */
export function exportSummary(state: ExportState): string {
  const done = state.parts.filter((part) => part.status === "completed").length;
  switch (state.status) {
    case "requested":
      return `Being written: ${done} of ${state.parts.length} services have written their part.`;
    case "failed": {
      const failed = state.parts
        .filter((part) => part.status === "failed")
        .map((part) => part.service);
      const why =
        FAILURE[state.failureReason ?? ""] ?? "it couldn't be finished";
      return `Failed: ${why}${failed.length ? ` (${failed.join(", ")})` : ""}. Nothing of it was kept.`;
    }
    default:
      return STATUS[state.status];
  }
}

export const exportStatusLabel = (status: ExportState["status"]) =>
  STATUS[status];

/** Whether an export can be asked for now: none being written. */
export const canRequestExport = (exports: Pick<ExportState, "status">[]) =>
  !exports.some((item) => item.status === "requested");

/** A size in bytes, in words ("2.5 MB"), in powers of 1,000. */
export function sizeOf(bytes: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000;
    unit++;
  }
  return unit === 0
    ? `${size} ${size === 1 ? "byte" : "bytes"}`
    : `${size.toFixed(1)} ${units[unit]}`;
}
