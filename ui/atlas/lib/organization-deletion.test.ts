import { describe, expect, it } from "vitest";

import {
  confirmsSlug,
  dayOf,
  daysUntil,
  deletionProgress,
  servicesByProgress,
  type DeletionState,
} from "./organization-deletion";

const now = new Date("2026-12-27T12:00:00Z");

const deletion = (over: Partial<DeletionState> = {}): DeletionState => ({
  status: "deleting",
  deleteAfter: "2027-01-26T12:00:00Z",
  purgedAt: null,
  services: [
    { service: "polis", purgedAt: null },
    { service: "agora", purgedAt: "2027-01-26T12:05:00Z" },
    { service: "hephaestus", purgedAt: null },
  ],
  ...over,
});

describe("daysUntil", () => {
  it("rounds up and never goes below zero", () => {
    expect(daysUntil("2027-01-26T12:00:00Z", now)).toBe(30);
    expect(daysUntil("2026-12-27T13:00:00Z", now)).toBe(1);
    expect(daysUntil("2026-12-20T12:00:00Z", now)).toBe(0);
  });
});

describe("deletionProgress", () => {
  it("counts the days left while it can be cancelled", () => {
    expect(deletionProgress(deletion(), now)).toEqual({
      cancellable: true,
      summary: "It will be deleted for good in 30 days.",
      purged: 1,
      total: 3,
    });
    expect(
      deletionProgress(deletion({ deleteAfter: "2026-12-28T00:00:00Z" }), now)
        .summary,
    ).toBe("It will be deleted for good in 1 day.");
    expect(
      deletionProgress(deletion({ deleteAfter: "2026-12-27T11:00:00Z" }), now)
        .summary,
    ).toBe("It will be deleted for good shortly.");
  });

  it("follows the services' purges once it's deleted", () => {
    const deleted = deletionProgress(deletion({ status: "deleted" }), now);
    expect(deleted.cancellable).toBe(false);
    expect(deleted.summary).toBe(
      "It's deleted: 1 of 3 services have purged its data.",
    );
    expect(
      deletionProgress(
        deletion({ status: "deleted", purgedAt: "2027-01-27T00:00:00Z" }),
        now,
      ).summary,
    ).toBe("It's deleted, and every service has purged its data.");
  });

  it("says nothing for an organization that isn't being deleted", () => {
    expect(deletionProgress(deletion({ status: "active" }), now)).toMatchObject(
      {
        cancellable: false,
        summary: "",
      },
    );
  });
});

describe("servicesByProgress", () => {
  it("lists the services still purging first, then by name", () => {
    expect(
      servicesByProgress(deletion().services).map((s) => s.service),
    ).toEqual(["hephaestus", "polis", "agora"]);
  });
});

describe("confirmsSlug", () => {
  it("takes the slug exactly, spaces around it aside", () => {
    expect(confirmsSlug(" acme ", "acme")).toBe(true);
    expect(confirmsSlug("Acme", "acme")).toBe(false);
    expect(confirmsSlug("", "acme")).toBe(false);
  });
});

describe("dayOf", () => {
  it("shows the day in UTC", () => {
    expect(dayOf("2027-01-26T23:30:00Z")).toBe("January 26, 2027");
  });
});
