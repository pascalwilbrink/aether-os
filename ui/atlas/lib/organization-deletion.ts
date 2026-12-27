/**
 * Deleting the organization (`docs/deletion.md`): what Settings shows while
 * it's being deleted, from Polis's `GET …/deletion`.
 */

/** Only what this file reads of Polis's `OrganizationDeletionResponse`. */
export interface DeletionState {
  status: "active" | "suspended" | "deleting" | "deleted";
  deleteAfter: string;
  purgedAt: string | null;
  services: { service: string; purgedAt: string | null }[];
}

export interface DeletionProgress {
  /** Whether it can still be cancelled. */
  cancellable: boolean;
  /** One line on where it stands. */
  summary: string;
  /** How many services have purged its data, of how many. */
  purged: number;
  total: number;
}

const DAY = 24 * 60 * 60 * 1000;

/** Whole days until `at`, rounded up, never below zero. */
export function daysUntil(at: string, now: Date): number {
  return Math.max(0, Math.ceil((new Date(at).getTime() - now.getTime()) / DAY));
}

/** Where the deletion stands, for the notice on Settings. */
export function deletionProgress(
  deletion: DeletionState,
  now: Date,
): DeletionProgress {
  const total = deletion.services.length;
  const purged = deletion.services.filter((service) => service.purgedAt).length;
  if (deletion.status === "deleting") {
    const days = daysUntil(deletion.deleteAfter, now);
    return {
      cancellable: true,
      summary:
        days === 0
          ? "It will be deleted for good shortly."
          : `It will be deleted for good in ${days} ${days === 1 ? "day" : "days"}.`,
      purged,
      total,
    };
  }
  if (deletion.status === "deleted") {
    return {
      cancellable: false,
      summary: deletion.purgedAt
        ? "It's deleted, and every service has purged its data."
        : `It's deleted: ${purged} of ${total} services have purged its data.`,
      purged,
      total,
    };
  }
  return { cancellable: false, summary: "", purged, total };
}

/** The services in the order Settings lists them: those still purging first, then by name. */
export function servicesByProgress<
  T extends { service: string; purgedAt: string | null },
>(services: T[]): T[] {
  return [...services].sort(
    (a, b) =>
      Number(Boolean(a.purgedAt)) - Number(Boolean(b.purgedAt)) ||
      a.service.localeCompare(b.service),
  );
}

/** Whether the typed slug confirms deleting the organization (spaces around it ignored). */
export const confirmsSlug = (typed: string, slug: string) =>
  typed.trim() === slug;

/** A day as Settings shows it ("January 26, 2027"), in UTC. */
export const dayOf = (at: string) =>
  new Date(at).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
