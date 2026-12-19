import { describe, expect, it } from "vitest";

import type { Invitation } from "./api/polis";
import {
  INVITATION_ROLES,
  invitationFrom,
  invitationOffer,
  invitationRows,
  outcomeOf,
  relativeDays,
  statusFrom,
} from "./invitations";

const NOW = new Date("2026-12-18T12:00:00Z");
const day = (offset: number) =>
  new Date(NOW.getTime() + offset * 24 * 60 * 60 * 1000).toISOString();

const invitation = (overrides: Partial<Invitation> = {}): Invitation => ({
  id: "i1",
  organizationId: "o1",
  personId: "p1",
  role: "member",
  status: "pending",
  invitedBy: "u1",
  createdAt: day(-2),
  expiresAt: day(28),
  decidedAt: null,
  revokedBy: null,
  revokeReason: null,
  membershipId: null,
  version: 1,
  ...overrides,
});

describe("INVITATION_ROLES", () => {
  it("never offers owner", () => {
    expect(INVITATION_ROLES.map((entry) => entry.role)).toEqual([
      "admin",
      "member",
      "viewer",
    ]);
  });
});

describe("statusFrom", () => {
  it("takes Polis's statuses, else pending", () => {
    expect(statusFrom("expired")).toBe("expired");
    expect(statusFrom("nonsense")).toBe("pending");
    expect(statusFrom(undefined)).toBe("pending");
    expect(statusFrom(["accepted"])).toBe("pending");
  });
});

describe("invitationFrom", () => {
  it("takes a role and whole days from 1 to 90, 30 when left empty", () => {
    expect(invitationFrom("admin", "")).toEqual({
      role: "admin",
      expiresInDays: 30,
    });
    expect(invitationFrom("viewer", " 7 ")).toEqual({
      role: "viewer",
      expiresInDays: 7,
    });
    expect(invitationFrom("member", "90")).toEqual({
      role: "member",
      expiresInDays: 90,
    });
  });
  it("refuses owner, unknown roles and days out of range", () => {
    expect(invitationFrom("owner", "30")).toHaveProperty("error");
    expect(invitationFrom("", "30")).toHaveProperty("error");
    expect(invitationFrom("member", "0")).toHaveProperty("error");
    expect(invitationFrom("member", "91")).toHaveProperty("error");
    expect(invitationFrom("member", "2.5")).toHaveProperty("error");
    expect(invitationFrom("member", "soon")).toHaveProperty("error");
  });
});

describe("relativeDays", () => {
  it("counts whole days from now", () => {
    expect(relativeDays(day(0), NOW)).toBe("today");
    expect(relativeDays(day(1), NOW)).toBe("tomorrow");
    expect(relativeDays(day(-1), NOW)).toBe("yesterday");
    expect(relativeDays(day(12), NOW)).toBe("in 12 days");
    expect(relativeDays(day(-3), NOW)).toBe("3 days ago");
  });
});

describe("outcomeOf", () => {
  it("says when a pending one expires, or that its time is up", () => {
    expect(outcomeOf(invitation(), NOW)).toBe("Expires in 28 days");
    expect(outcomeOf(invitation({ expiresAt: day(-0.1) }), NOW)).toBe(
      "Expired, closing soon",
    );
  });
  it("says what became of a decided one, and when", () => {
    expect(
      outcomeOf(invitation({ status: "accepted", decidedAt: day(-1) }), NOW),
    ).toBe("Accepted yesterday");
    expect(
      outcomeOf(invitation({ status: "expired", decidedAt: day(-4) }), NOW),
    ).toBe("Expired 4 days ago");
    expect(
      outcomeOf(
        invitation({
          status: "revoked",
          revokeReason: "revoked",
          decidedAt: day(0),
        }),
        NOW,
      ),
    ).toBe("Revoked today");
    expect(
      outcomeOf(
        invitation({
          status: "revoked",
          revokeReason: "inviter_lost_access",
          decidedAt: day(-2),
        }),
        NOW,
      ),
    ).toBe("Revoked: the inviter is no longer an owner or admin 2 days ago");
  });
});

describe("invitationRows", () => {
  it("names the person and inviter, and lets pending ones be revoked", () => {
    const rows = invitationRows(
      [
        invitation(),
        invitation({
          id: "i2",
          personId: "gone",
          invitedBy: "u9abcdef0",
          status: "revoked",
          revokeReason: "person_deleted",
        }),
      ],
      [{ id: "p1", name: "Ada", email: "ada@example.com" }],
      [{ id: "u1", displayName: "Bo" }],
      NOW,
    );
    expect(
      rows.map((r) => [r.person?.name ?? null, r.invitedBy, r.revocable]),
    ).toEqual([
      ["Ada", "Bo", true],
      [null, "Unknown user u9abcdef", false],
    ]);
  });
});

describe("invitationOffer", () => {
  const summary = (status: Invitation["status"]) => ({
    id: "i1",
    role: "member" as const,
    status,
    expiresAt: day(10),
  });
  it("invites someone who hasn't signed up and was never invited", () => {
    expect(invitationOffer({ userId: null, invitation: null })).toEqual({
      kind: "invite",
    });
  });
  it("shows a pending invitation, signed up or not", () => {
    expect(
      invitationOffer({ userId: null, invitation: summary("pending") }),
    ).toEqual({
      kind: "pending",
    });
    expect(
      invitationOffer({ userId: "u1", invitation: summary("pending") }),
    ).toEqual({
      kind: "pending",
    });
  });
  it("invites again after one expired or was revoked", () => {
    expect(
      invitationOffer({ userId: null, invitation: summary("expired") }),
    ).toEqual({
      kind: "invite_again",
      last: "expired",
    });
    expect(
      invitationOffer({ userId: null, invitation: summary("revoked") }),
    ).toEqual({
      kind: "invite_again",
      last: "revoked",
    });
  });
  it("offers nothing once they've signed up or accepted", () => {
    expect(invitationOffer({ userId: "u1", invitation: null })).toEqual({
      kind: "none",
    });
    expect(
      invitationOffer({ userId: "u1", invitation: summary("expired") }),
    ).toEqual({
      kind: "none",
    });
    expect(
      invitationOffer({ userId: null, invitation: summary("accepted") }),
    ).toEqual({
      kind: "none",
    });
  });
});
